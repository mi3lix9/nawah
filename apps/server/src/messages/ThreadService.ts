import {
  Forbidden,
  Invalid,
  MAX_POST_TAGS,
  NotFound,
  type ConversationId,
  type Message,
  type MessageId,
  type PersonId,
  type RoomId,
  type ThreadCursor,
  type ThreadSummary,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { signalGroupEvent } from "../automations/signal.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { dropMessageFiles } from "../media/trash.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { GroupPermissions, inRoom } from "../permissions/GroupPermissions.ts"
import { dedupe, now } from "../util.ts"
import {
  accessToConversation,
  audienceOf,
  channelOfConversation,
  topicFilter,
  topicVisible,
} from "../channels/shared.ts"
import { requireMuteTime } from "../folders/FolderService.ts"
import { notHidden, unreadThread } from "./hides.ts"
import { publishInConversation } from "./publish.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "./rows.ts"
import { threadMutedUntil } from "./threadMutes.ts"

/** A Bot turn still in flight writes into its thread: a thread can't be deleted under it. */
const IN_FLIGHT = ["queued", "starting", "running", "awaiting-approval"]

/**
 * A thread's life beyond its replies: the per-conversation list, open/closed, delete, and my read mark.
 * A thread is a root (`thread_root_id IS NULL`) that has had a reply (`last_reply_at IS NOT NULL`).
 */
export class ThreadService extends Context.Service<
  ThreadService,
  {
    /** Open threads (or closed ones), newest reply first; only the ones I follow when `subscribed`. Members only. */
    inConversation(
      me: PersonId,
      conversationId: ConversationId,
      closed: boolean,
      subscribed: boolean,
      before: ThreadCursor | null,
      limit: number,
    ): Effect.Effect<Array<ThreadSummary>, NotFound | Forbidden>
    /** The starter or whoever holds ManageThreads closes (`closed`) or reopens it. Never closes a Bot chat's thread. */
    setClosed(
      actor: PersonId,
      rootId: MessageId,
      closed: boolean,
    ): Effect.Effect<Message, NotFound | Forbidden | Invalid>
    /** The starter or whoever holds ManageThreads removes every reply; the root stays a plain message. */
    delete(actor: PersonId, rootId: MessageId): Effect.Effect<void, NotFound | Forbidden | Invalid>
    /** A forum Post's tags: its author or whoever holds ManageThreads. Ids must be the room's tags. */
    setTags(
      actor: PersonId,
      rootId: MessageId,
      tagIds: ReadonlyArray<string>,
    ): Effect.Effect<Message, NotFound | Forbidden | Invalid>
    markRead(me: PersonId, rootId: MessageId): Effect.Effect<void, NotFound | Forbidden | Invalid>
    /** I follow the thread (`on`) or stop following it; my other sessions hear it. */
    subscribe(me: PersonId, rootId: MessageId, on: boolean): Effect.Effect<void, NotFound | Forbidden | Invalid>
    /** The thread's replies notify me no more until `until`; null unmutes. Pushes ThreadSubscribed to my sessions. */
    mute(me: PersonId, rootId: MessageId, until: number | null): Effect.Effect<void, NotFound | Forbidden | Invalid>
  }
>()("@nawah/server/messages/ThreadService") {
  static readonly layer = Layer.effect(
    ThreadService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const conversations = yield* ConversationService
      const events = yield* LiveEvents
      const permissions = yield* GroupPermissions

      const view = (id: string, viewer: string | null = null) =>
        sql<MessageRow>`SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.id = ${id}`.pipe(
          Effect.flatMap((rows) => loadMessages(sql, rows, viewer)),
          Effect.map((r) => r[0]!),
          Effect.orDie,
        )

      /** The thread root, when `actor` is a member of its conversation. */
      const loadThread = Effect.fnUntraced(function* (actor: PersonId, rootId: MessageId) {
        const [row] = yield* sql<MessageRow & { lastReplySeq: number | null }>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)}, m.last_reply_seq FROM messages m WHERE m.id = ${rootId}`.pipe(
          Effect.orDie,
        )
        if (!row) return yield* new NotFound({ what: "message", id: rootId })
        const ctx = yield* conversations.require(row.conversationId as ConversationId, actor)
        if (row.threadRootId !== null || row.lastReplyAt === null)
          return yield* new Invalid({ message: "Not a thread" })
        return { row, ...ctx }
      })

      /** The thread's starter, or whoever holds ManageThreads in its room. A Chat has no moderators. */
      const requireModerator = Effect.fnUntraced(function* (
        actor: PersonId,
        row: MessageRow,
        roomId: string | null,
        what: string,
      ) {
        if (row.authorId === actor) return
        // A channel's admins moderate its threads.
        if ((yield* accessToConversation(sql, row.conversationId, actor).pipe(Effect.orDie))?.admin) return
        if (roomId === null) return yield* new Forbidden({ message: `Only who started the thread can ${what} it` })
        yield* permissions.require(inRoom(roomId as RoomId), actor, "ManageThreads")
      })

      const publish = Effect.fnUntraced(function* (conversationId: ConversationId, message: Message) {
        yield* publishInConversation(
          sql,
          events,
          conversationId,
          conversations.participantPersons(conversationId),
          message,
        )
      })

      const inConversation = Effect.fn("ThreadService.inConversation")(function* (
        me: PersonId,
        conversationId: ConversationId,
        closed: boolean,
        subscribed: boolean,
        before: ThreadCursor | null,
        limit: number,
      ) {
        const { conversation } = yield* conversations.require(conversationId, me)
        const topics =
          conversation.kind === "channel"
            ? { topics: (yield* accessToConversation(sql, conversationId, me).pipe(Effect.orDie))?.topics ?? null }
            : { topics: null }
        // All threads ride messages_threads_open / _closed: one range scan, newest reply first, stops at the limit.
        // The predicates are literal SQL (not parameters) so the planner matches the partial index.
        // Followed ones start from thread_subscriptions_member: my few threads in this conversation, then sort.
        const rows = yield* sql<MessageRow & { unread: boolean; subscribed: boolean; mutedUntil: number | null }>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)}, ${unreadThread(sql, me)} AS unread,
            ts.member_id IS NOT NULL AS subscribed,
            (SELECT tm.muted_until FROM thread_mutes tm
             WHERE tm.root_id = m.id AND tm.person_id = ${me} AND tm.muted_until > ${yield* now}) AS muted_until
          FROM ${subscribed ? sql`thread_subscriptions ts JOIN messages m ON m.id = ts.root_id` : sql`messages m LEFT JOIN thread_subscriptions ts ON ts.root_id = m.id`}
            AND ts.member_id = ${me}
          LEFT JOIN thread_reads tr ON tr.root_id = m.id AND tr.member_id = ${me}
          WHERE m.conversation_id = ${conversationId} AND m.thread_root_id IS NULL AND m.last_reply_at IS NOT NULL
            AND ${subscribed ? sql`ts.conversation_id = ${conversationId}` : sql`TRUE`}
            AND ${topicFilter(sql, topics)} AND ${notHidden(sql, me)}
            AND ${closed ? sql`m.thread_closed_at IS NOT NULL` : sql`m.thread_closed_at IS NULL`}
            AND ${before ? sql`(m.last_reply_at, m.id) < (${before.lastReplyAt}::float8, ${before.id}::text)` : sql`TRUE`}
          ORDER BY m.last_reply_at DESC, m.id DESC LIMIT ${Math.min(limit, 100)}`.pipe(Effect.orDie)
        const roots = yield* loadMessages(sql, rows, me).pipe(Effect.orDie)
        return roots.map((root, i): ThreadSummary => ({
          root,
          unread: rows[i]!.unread,
          subscribed: rows[i]!.subscribed,
          mutedUntil: rows[i]!.mutedUntil,
        }))
      })

      /** Automations waiting on a Thread event in a Group room (the scheduler hands them on). */
      const threadEvent = Effect.fnUntraced(function* (
        row: MessageRow,
        event: "thread-closed" | "tag-added",
        reason: string,
        tag?: { readonly id: string; readonly name: string },
      ) {
        const [room] = yield* sql<{ id: string; groupId: string }>`
          SELECT id, group_id FROM rooms WHERE conversation_id = ${row.conversationId}`.pipe(Effect.orDie)
        if (!room) return
        yield* signalGroupEvent(sql, {
          groupId: room.groupId,
          event,
          roomId: room.id,
          conversationId: row.conversationId,
          threadRootId: row.id,
          ...(tag ? { tag } : {}),
          reason,
          payload: row.threadTitle ? `${row.threadTitle}\n\n${row.body}` : row.body,
        })
      })

      const setClosed = Effect.fn("ThreadService.setClosed")(function* (
        actor: PersonId,
        rootId: MessageId,
        closed: boolean,
      ) {
        const { row, conversation } = yield* loadThread(actor, rootId)
        // A Bot chat's threads are all open: its list has no Closed tab to find one again.
        if (closed && conversation.kind === "bot-chat")
          return yield* new Forbidden({ message: "A Bot chat's threads can't be closed" })
        yield* requireModerator(actor, row, conversation.roomId, closed ? "close" : "reopen")
        const t = yield* now
        const changed = yield* sql`
          UPDATE messages SET thread_closed_at = ${closed ? t : null}, thread_closed_by = ${closed ? actor : null}
          WHERE id = ${rootId} AND (thread_closed_at IS NOT NULL) <> ${closed} RETURNING id`.pipe(Effect.orDie)
        const message = yield* view(rootId, actor)
        yield* publish(message.conversationId, message)
        if (closed && changed.length > 0) yield* threadEvent(row, "thread-closed", "Thread closed")
        return message
      })

      const del = Effect.fn("ThreadService.delete")(function* (actor: PersonId, rootId: MessageId) {
        const { row, conversation } = yield* loadThread(actor, rootId)
        yield* requireModerator(actor, row, conversation.roomId, "delete")
        const post =
          (yield* sql`SELECT 1 FROM rooms WHERE conversation_id = ${row.conversationId} AND kind = 'forum'`.pipe(
            Effect.orDie,
          )).length > 0
        const [busy] = yield* sql`
          SELECT 1 FROM bot_turns WHERE thread_root_id = ${rootId} AND state IN ${sql.in(IN_FLIGHT)} LIMIT 1`.pipe(
          Effect.orDie,
        )
        if (busy) return yield* new Invalid({ message: "A Bot is still working in this thread. Stop it first." })
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // First, as a send does: no reply with a file lands until the commit.
              yield* sql`SELECT 1 FROM conversations WHERE id = ${row.conversationId} FOR UPDATE`
              yield* dropMessageFiles(sql`m.thread_root_id = ${rootId}`)
              // The replies' pins go with them (message_pins cascades from messages).
              // The replies' text must not live on in anyone's Inbox either. Reactions and thread_reads cascade.
              yield* sql`DELETE FROM inbox_items WHERE message_id IN (SELECT id FROM messages WHERE thread_root_id = ${rootId})`
              yield* sql`DELETE FROM messages WHERE thread_root_id = ${rootId}`
              yield* sql`DELETE FROM thread_reads WHERE root_id = ${rootId}`
              yield* sql`DELETE FROM thread_subscriptions WHERE root_id = ${rootId}`
              yield* sql`DELETE FROM thread_mutes WHERE root_id = ${rootId}`
              // A forum Post stays a Post (title, tags, listed with 0 replies); any other root is a plain message again.
              yield* sql`
                UPDATE messages SET reply_count = 0, last_reply_seq = NULL, thread_closed_at = NULL, thread_closed_by = NULL,
                  last_reply_at = CASE WHEN ${post} THEN created_at END,
                  thread_title = CASE WHEN ${post} THEN thread_title END,
                  thread_title_by = CASE WHEN ${post} THEN thread_title_by END
                WHERE id = ${rootId}`
            }),
          )
          .pipe(Effect.orDie, Effect.provideService(SqlClient.SqlClient, sql))
        const conversationId = row.conversationId as ConversationId
        const channelId = yield* channelOfConversation(sql, conversationId).pipe(Effect.orDie)
        const readers = channelId
          ? (yield* audienceOf(sql, channelId).pipe(Effect.orDie)).people.map((p) => p.person)
          : yield* conversations.participantPersons(conversationId)
        yield* events.publish(readers, {
          _tag: "ThreadDeleted",
          conversationId,
          rootMessageId: rootId,
        })
        yield* publish(conversationId, yield* view(rootId))
      })

      const setTags = Effect.fn("ThreadService.setTags")(function* (
        actor: PersonId,
        rootId: MessageId,
        tagIds: ReadonlyArray<string>,
      ) {
        const { row, conversation } = yield* loadThread(actor, rootId)
        const [room] = yield* sql<{ kind: string; tags: ReadonlyArray<{ id: string }> }>`
          SELECT kind, tags FROM rooms WHERE conversation_id = ${row.conversationId}`.pipe(Effect.orDie)
        if (room?.kind !== "forum" || row.threadTitle === null)
          return yield* new Invalid({ message: "Only a forum Post has tags" })
        if (row.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
        yield* requireModerator(actor, row, conversation.roomId, "tag")
        const ids = dedupe(tagIds)
        const known = new Set(room.tags.map((t) => t.id))
        if (ids.length > MAX_POST_TAGS || !ids.every((id) => known.has(id)))
          return yield* new Invalid({ message: "Pick tags from this room's tags" })
        yield* sql`UPDATE messages SET tags = ${ids}::text[] WHERE id = ${rootId}`.pipe(Effect.orDie)
        const message = yield* view(rootId, actor)
        yield* publish(message.conversationId, message)
        for (const id of ids.filter((x) => !row.tags.includes(x))) {
          const tag = room.tags.find((x) => x.id === id) as { id: string; name?: string } | undefined
          yield* threadEvent(row, "tag-added", `Tag added: ${tag?.name ?? id}`, { id, name: tag?.name ?? id })
        }
        return message
      })

      const markRead = Effect.fn("ThreadService.markRead")(function* (me: PersonId, rootId: MessageId) {
        const { row } = yield* loadThread(me, rootId)
        yield* sql`
          INSERT INTO thread_reads (root_id, member_id, read_seq, read_at)
          VALUES (${rootId}, ${me}, ${row.lastReplySeq ?? 0}, ${yield* now})
          ON CONFLICT (root_id, member_id) DO UPDATE SET read_at = EXCLUDED.read_at,
            read_seq = GREATEST(thread_reads.read_seq, EXCLUDED.read_seq)`.pipe(Effect.orDie)
      })

      const subscribe = Effect.fn("ThreadService.subscribe")(function* (me: PersonId, rootId: MessageId, on: boolean) {
        const { row } = yield* loadThread(me, rootId)
        const conversationId = row.conversationId as ConversationId
        const changed = on
          ? yield* sql`
              INSERT INTO thread_subscriptions (root_id, member_id, conversation_id) VALUES (${rootId}, ${me}, ${conversationId})
              ON CONFLICT DO NOTHING RETURNING 1`.pipe(Effect.orDie)
          : yield* sql`DELETE FROM thread_subscriptions WHERE root_id = ${rootId} AND member_id = ${me} RETURNING 1`.pipe(
              Effect.orDie,
            )
        if (changed.length > 0)
          yield* events.publish([me], {
            _tag: "ThreadSubscribed",
            conversationId,
            rootMessageId: rootId,
            subscribed: on,
            mutedUntil: yield* threadMutedUntil(sql, me, rootId).pipe(Effect.orDie),
          })
      })

      const mute = Effect.fn("ThreadService.mute")(function* (me: PersonId, rootId: MessageId, until: number | null) {
        yield* requireMuteTime(until)
        const { row, conversation } = yield* loadThread(me, rootId)
        if (conversation.kind === "channel") {
          const access = yield* accessToConversation(sql, conversation.id, me).pipe(Effect.orDie)
          if (!access?.canRead || !topicVisible(access, row.tags[0] ?? null))
            return yield* new NotFound({ what: "message", id: rootId })
        }
        yield* (
          until === null
            ? sql`DELETE FROM thread_mutes WHERE root_id = ${rootId} AND person_id = ${me}`
            : sql`INSERT INTO thread_mutes (root_id, person_id, muted_until) VALUES (${rootId}, ${me}, ${until})
                  ON CONFLICT (root_id, person_id) DO UPDATE SET muted_until = EXCLUDED.muted_until`
        ).pipe(Effect.orDie)
        const following = yield* sql`
          SELECT 1 FROM thread_subscriptions WHERE root_id = ${rootId} AND member_id = ${me}`.pipe(Effect.orDie)
        yield* events.publish([me], {
          _tag: "ThreadSubscribed",
          conversationId: row.conversationId as ConversationId,
          rootMessageId: rootId,
          subscribed: following.length > 0,
          mutedUntil: until,
        })
      })

      return ThreadService.of({ inConversation, setClosed, delete: del, setTags, markRead, subscribe, mute })
    }),
  )
}
