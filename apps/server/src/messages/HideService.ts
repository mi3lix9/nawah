import {
  Forbidden,
  Invalid,
  NotFound,
  type ConversationId,
  type GroupId,
  type MessageId,
  type PersonId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { asMember, dedupe, now } from "../util.ts"
import { tombstone, unreadMain } from "./hides.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "./rows.ts"
import { threadMutedUntil } from "./threadMutes.ts"

/**
 * "Delete only for me": `message_hides` says which messages one person no longer sees. Every read for a person leaves
 * them out (see hides.ts); nobody else is told anything.
 */
export class HideService extends Context.Service<
  HideService,
  {
    /** All or none. Again is fine. */
    hide(me: PersonId, messageIds: ReadonlyArray<MessageId>): Effect.Effect<void, NotFound | Forbidden | Invalid>
  }
>()("@nawah/server/messages/HideService") {
  static readonly layer = Layer.effect(
    HideService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const conversations = yield* ConversationService
      const events = yield* LiveEvents

      const load = (ids: ReadonlyArray<string>) =>
        ids.length === 0
          ? Effect.succeed([] as ReadonlyArray<MessageRow>)
          : sql<MessageRow>`SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE ${sql.in("m.id", ids)} ORDER BY m.seq`.pipe(
              Effect.orDie,
            )

      /** What my devices show of the conversation besides the message: its row, and no badge once nothing is unread. */
      const tellRow = Effect.fnUntraced(function* (
        me: PersonId,
        conversationId: ConversationId,
        groupId: string | null,
      ) {
        const row = yield* groupId === null
          ? conversations.conversationRow(me, conversationId)
          : conversations.groupRow(me, groupId as GroupId)
        if (row) yield* events.publish([me], { _tag: "HomeRowUpserted", row })
        const [mark] = yield* sql<{ unread: boolean; lastReadSeq: number }>`
          SELECT ${unreadMain(sql)} AS unread, p.last_read_seq FROM conversations c
          JOIN participants p ON p.conversation_id = c.id AND p.member_id = ${me} WHERE c.id = ${conversationId}`.pipe(
          Effect.orDie,
        )
        if (mark && !mark.unread)
          yield* events.publish([me], {
            _tag: "Read",
            marker: { conversationId, memberId: asMember(me), seq: mark.lastReadSeq },
          })
      })

      const hide = Effect.fn("HideService.hide")(function* (me: PersonId, messageIds: ReadonlyArray<MessageId>) {
        const ids = dedupe(messageIds)
        const rows = yield* load(ids)
        const missing = ids.find((id) => !rows.some((r) => r.id === id))
        if (missing !== undefined) return yield* new NotFound({ what: "message", id: missing })
        const places = new Map<string, string | null>()
        for (const cid of dedupe(rows.map((r) => r.conversationId))) {
          const { conversation } = yield* conversations.require(cid as ConversationId, me)
          if (conversation.kind === "channel")
            return yield* new Invalid({ message: "A channel's posts can't be deleted only for you" })
          places.set(cid, conversation.groupId)
        }
        if (rows.length === 0) return
        const t = yield* now
        const { hidden, left } = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const hidden = yield* sql<{ messageId: string }>`
                INSERT INTO message_hides (member_id, message_id, conversation_id, thread_root_id, main_flow, seq, at)
                SELECT ${me}, m.id, m.conversation_id, m.thread_root_id, m.thread_root_id IS NULL OR m.also_sent_to_room, m.seq, ${t}::float8
                FROM messages m WHERE ${sql.in("m.id", ids)}
                ON CONFLICT DO NOTHING RETURNING message_id`
              yield* sql`DELETE FROM message_pins WHERE member_id = ${me} AND ${sql.in("message_id", ids)}`
              // An approval or a Bot request stays in the Inbox: it still waits for an answer.
              yield* sql`DELETE FROM inbox_items WHERE person_id = ${me} AND kind IN ('mention', 'reply') AND ${sql.in("message_id", ids)}`
              // What a Bot answered only me from it goes too, as when the message is deleted.
              yield* sql`DELETE FROM private_messages WHERE person_id = ${me} AND id IN (
                SELECT private_message_id FROM private_message_sources WHERE ${sql.in("message_id", ids)})`
              const left = yield* sql<{ rootId: string }>`
                DELETE FROM thread_subscriptions WHERE member_id = ${me} AND ${sql.in("root_id", ids)} RETURNING root_id`
              // The "@" marker goes back to the last mention I still have.
              yield* sql`
                UPDATE participants p SET last_mention_seq = COALESCE((
                  SELECT max(m.seq) FROM inbox_items i JOIN messages m ON m.id = i.message_id
                  WHERE i.person_id = ${me} AND i.conversation_id = p.conversation_id AND i.kind IN ('mention', 'reply')
                    AND NOT i.pin AND (m.thread_root_id IS NULL OR m.also_sent_to_room)), 0)
                WHERE p.member_id = ${me} AND ${sql.in("p.conversation_id", [...places.keys()])}
                  AND EXISTS (SELECT 1 FROM message_hides mh WHERE mh.member_id = ${me}
                                AND mh.conversation_id = p.conversation_id AND mh.seq = p.last_mention_seq)`
              return { hidden: new Set(hidden.map((r) => r.messageId)), left: left.map((r) => r.rootId) }
            }),
          )
          .pipe(Effect.orDie)
        const gone = rows.filter((r) => hidden.has(r.id))
        for (const m of yield* loadMessages(sql, gone, me).pipe(Effect.orDie))
          yield* events.publish([me], { _tag: "MessageUpserted", message: tombstone(m, t) })
        for (const rootMessageId of left)
          yield* events.publish([me], {
            _tag: "ThreadSubscribed",
            conversationId: rows.find((r) => r.id === rootMessageId)!.conversationId as ConversationId,
            rootMessageId: rootMessageId as MessageId,
            subscribed: false,
            mutedUntil: yield* threadMutedUntil(sql, me, rootMessageId).pipe(Effect.orDie),
          })
        // The Threads they were in count one reply less, for me.
        const roots = yield* load(dedupe(gone.flatMap((r) => (r.threadRootId ? [r.threadRootId] : []))))
        const hiddenRoots = yield* sql<{ messageId: string }>`
          SELECT message_id FROM message_hides WHERE member_id = ${me} AND message_id = ANY(${roots.map((r) => r.id)}::text[])`.pipe(
          Effect.orDie,
        )
        const shown = roots.filter((r) => !hiddenRoots.some((h) => h.messageId === r.id))
        for (const message of yield* loadMessages(sql, shown, me).pipe(Effect.orDie))
          yield* events.publish([me], { _tag: "MessageUpserted", message })
        for (const [cid, groupId] of places) yield* tellRow(me, cid as ConversationId, groupId)
      })

      return HideService.of({ hide })
    }),
  )
}
