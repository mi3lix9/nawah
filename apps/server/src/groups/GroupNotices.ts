import {
  GROUP_EVENT_REF,
  Invalid,
  type ConversationId,
  type Forbidden,
  type GroupEvent,
  type GroupId,
  type MessageId,
  type NotFound,
  type PersonId,
  type RemoverShown,
  type RoomId,
  type SystemMessageSettings,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { publishMessage } from "../messages/publish.ts"
import { ACTOR_FOR_ADMINS, loadMessages, MESSAGE_COLUMNS, type MessageRow } from "../messages/rows.ts"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
import { newId, now } from "../util.ts"

/** Joins (and Bots added) go to the join room; every other notice to the first room. */
const isJoin = (e: GroupEvent) => e.type === "joined" || e.type === "added"

/**
 * Group notices: a `system` message with a `GroupEvent` body, in the Group's first room (joins in the room the
 * Group picked, or nowhere). It takes a seq but leaves `last_main_seq` and `last_message_at`, so it is never unread
 * and never moves the Group up the list.
 */
export class GroupNotices extends Context.Service<
  GroupNotices,
  {
    /** After the change committed. Never fails: a lost notice must not undo a join or a removal. */
    post(groupId: GroupId, event: GroupEvent): Effect.Effect<void>
    /**
     * A notice in one conversation of any kind (a pin in a 1:1 Chat), in the main flow (`threadRootId` null) or in a
     * thread. It takes a seq but touches no reply count, `last_main_seq` or `last_message_at`. Never fails.
     */
    postIn(conversationId: ConversationId, threadRootId: MessageId | null, event: GroupEvent): Effect.Effect<void>
    settings(me: PersonId, groupId: GroupId): Effect.Effect<SystemMessageSettings, NotFound | Forbidden>
    set(
      me: PersonId,
      groupId: GroupId,
      joinRoomId: RoomId | null,
      showRemover: RemoverShown,
    ): Effect.Effect<SystemMessageSettings, NotFound | Forbidden | Invalid>
  }
>()("@nawah/server/groups/GroupNotices") {
  static readonly layer = Layer.effect(
    GroupNotices,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const events = yield* LiveEvents
      const conversations = yield* ConversationService
      const permissions = yield* GroupPermissions

      /** The Group's first room: the oldest one still there. */
      const firstRoom = (groupId: GroupId) =>
        sql<{ id: string; conversationId: string }>`
          SELECT r.id, r.conversation_id FROM rooms r JOIN conversations c ON c.id = r.conversation_id
          WHERE r.group_id = ${groupId} ORDER BY c.created_at, r.id LIMIT 1`.pipe(Effect.map((rows) => rows[0] ?? null))

      const read = Effect.fnUntraced(function* (groupId: GroupId) {
        const [g] = yield* sql<{ joinRoomId: string | null; joinOff: boolean; showRemover: RemoverShown }>`
          SELECT join_room_id, join_off, show_remover FROM groups WHERE id = ${groupId}`
        if (!g) return null
        const first = g.joinOff || g.joinRoomId !== null ? null : yield* firstRoom(groupId)
        const joinRoomId = g.joinOff ? null : ((g.joinRoomId ?? first?.id ?? null) as RoomId | null)
        return { joinRoomId, showRemover: g.showRemover }
      })

      /** Inserts the notice and tells the conversation's people. `stored` is the event as written to the body. */
      const write = Effect.fnUntraced(function* (
        conversationId: ConversationId,
        threadRootId: MessageId | null,
        event: GroupEvent,
        stored: Record<string, unknown>,
      ) {
        const authorId = event.type === "removed" || !("actor" in event) ? event.member : event.actor
        const id = newId("m") as MessageId
        yield* sql.withTransaction(
          Effect.gen(function* () {
            const t = yield* now
            const [{ seq }] = (yield* sql<{ seq: number }>`
              UPDATE conversations SET last_seq = last_seq + 1 WHERE id = ${conversationId} RETURNING last_seq AS seq`) as [
              { seq: number },
            ]
            yield* sql`
              INSERT INTO messages (id, conversation_id, seq, author_id, kind, body, ref, thread_root_id, created_at)
              VALUES (${id}, ${conversationId}, ${seq}, ${authorId}, 'system', ${JSON.stringify(stored)}, ${GROUP_EVENT_REF}, ${threadRootId}, ${t})`
          }),
        )

        const people = yield* conversations.participantPersons(conversationId)
        const [row] = yield* sql<MessageRow>`SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.id = ${id}`
        if (!row) return
        if (!row.body.includes(ACTOR_FOR_ADMINS)) {
          const [message] = yield* loadMessages(sql, [row])
          return yield* publishMessage(sql, events, people, message!)
        }
        // Each person gets it as they may see it: admins with the remover, everyone else without.
        for (const person of people) {
          const [message] = yield* loadMessages(sql, [row], person)
          yield* events.publish([person], { _tag: "MessageUpserted", message: message! })
        }
      })

      const post = Effect.fn("GroupNotices.post")(
        function* (groupId: GroupId, event: GroupEvent) {
          const [g] = yield* sql<{ joinRoomId: string | null; joinOff: boolean; showRemover: RemoverShown }>`
            SELECT join_room_id, join_off, show_remover FROM groups WHERE id = ${groupId}`
          if (!g) return
          if (isJoin(event) && g.joinOff) return
          const [chosen] =
            isJoin(event) && g.joinRoomId !== null
              ? yield* sql<{ conversationId: string }>`SELECT conversation_id FROM rooms WHERE id = ${g.joinRoomId}`
              : []
          const conversationId = (chosen?.conversationId ??
            (yield* firstRoom(groupId))?.conversationId ??
            null) as ConversationId | null
          if (conversationId === null) return

          // A removal is written by the one removed, so the author never gives the remover away.
          let stored: Record<string, unknown> = event
          if (event.type === "removed") {
            const { actor, ...rest } = event
            stored =
              actor === undefined || g.showRemover === "none"
                ? rest
                : g.showRemover === "admins"
                  ? { ...rest, actor, actorFor: "admins" }
                  : { ...rest, actor }
          }
          yield* write(conversationId, null, event, stored)
        },
        (effect, groupId) =>
          effect.pipe(Effect.catchCause((cause) => Effect.logError(`group notice failed in ${groupId}`, cause))),
      )

      const settings = Effect.fn("GroupNotices.settings")(function* (me: PersonId, groupId: GroupId) {
        yield* permissions.requireMember(groupId, me)
        const s = yield* read(groupId).pipe(Effect.orDie)
        return { joinRoomId: s?.joinRoomId ?? null, showRemover: s?.showRemover ?? "admins" }
      })

      const set = Effect.fn("GroupNotices.set")(function* (
        me: PersonId,
        groupId: GroupId,
        joinRoomId: RoomId | null,
        showRemover: RemoverShown,
      ) {
        yield* permissions.require(inGroup(groupId), me, "ManageGroup")
        if (joinRoomId !== null) {
          const [room] = yield* sql`SELECT 1 FROM rooms WHERE id = ${joinRoomId} AND group_id = ${groupId}`.pipe(
            Effect.orDie,
          )
          if (!room) return yield* new Invalid({ message: "Pick a room of this Group" })
        }
        // The first room is stored as null, so it stays the default if the rooms are reordered or it is deleted.
        const first = joinRoomId === null ? null : yield* firstRoom(groupId).pipe(Effect.orDie)
        const stored = joinRoomId === null || first?.id === joinRoomId ? null : joinRoomId
        yield* sql`UPDATE groups SET join_room_id = ${stored}, join_off = ${joinRoomId === null}, show_remover = ${showRemover}
                   WHERE id = ${groupId}`.pipe(Effect.orDie)
        return { joinRoomId, showRemover }
      })

      const postIn = Effect.fn("GroupNotices.postIn")(
        function* (conversationId: ConversationId, threadRootId: MessageId | null, event: GroupEvent) {
          yield* write(conversationId, threadRootId, event, event)
        },
        (effect, conversationId) =>
          effect.pipe(Effect.catchCause((cause) => Effect.logError(`notice failed in ${conversationId}`, cause))),
      )

      return GroupNotices.of({ post, postIn, settings, set })
    }),
  )
}
