import { DELETED_GROUP_MS, type GroupId } from "@nawah/contracts"
import { Effect } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { everyHour } from "../conversations/ReceiptPruner.ts"
import { trashUnusedMedia } from "../media/trash.ts"
import { emptyTrash } from "../messages/MessagePruner.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { photoKey } from "./GroupService.ts"
import { PhotoStore } from "./PhotoStore.ts"

/**
 * One transaction on a Group whose time is over at `cutoff`. The row in `deleted_groups` is asked for again and locked
 * first: false, with nothing touched, when it isn't there (never deleted, or brought back) or its time isn't over.
 */
const ifOver = <E, R>(groupId: GroupId, cutoff: number, body: Effect.Effect<void, E, R>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        const over = yield* sql`
          SELECT 1 FROM deleted_groups WHERE deleted_group_id = ${groupId} AND deleted_at <= ${cutoff} FOR UPDATE`
        if (over.length === 0) return false
        yield* body
        return true
      }),
    )
  })

/** Removes one Group for good, a room at a time so that no transaction holds all of it. Answers whether it did. */
export const purgeGroup = Effect.fn("purgeGroup")(function* (groupId: GroupId, cutoff: number) {
  const sql = yield* SqlClient.SqlClient
  const store = yield* PhotoStore

  const rooms = yield* sql<{ id: string; conversationId: string }>`
    SELECT id, conversation_id FROM rooms WHERE group_id = ${groupId} ORDER BY id`
  for (const room of rooms) {
    const done = yield* ifOver(
      groupId,
      cutoff,
      Effect.gen(function* () {
        const media = yield* sql<{ mediaId: string }>`
          SELECT DISTINCT mm.media_id FROM message_media mm JOIN messages m ON m.id = mm.message_id
          WHERE m.conversation_id = ${room.conversationId}`
        yield* sql`DELETE FROM inbox_items WHERE conversation_id = ${room.conversationId}`
        yield* sql`
          DELETE FROM email_outbox WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ${room.conversationId})`
        yield* sql`DELETE FROM rooms WHERE id = ${room.id}`
        // Messages, receipts, Bot turns, Approvals and threads go with it.
        yield* sql`DELETE FROM conversations WHERE id = ${room.conversationId}`
        yield* trashUnusedMedia(media.map((m) => m.mediaId))
      }),
    )
    if (!done) return false
  }

  return yield* ifOver(
    groupId,
    cutoff,
    Effect.gen(function* () {
      yield* sql`DELETE FROM inbox_items WHERE group_id = ${groupId}`
      yield* sql`DELETE FROM bot_grants WHERE subject_kind = 'group' AND subject_id = ${groupId}`
      const stories = yield* sql<{ mediaId: string | null }>`
        DELETE FROM stories WHERE owner_kind = 'group' AND owner_id = ${groupId} RETURNING media_id`
      yield* trashUnusedMedia(stories.flatMap((s) => (s.mediaId === null ? [] : [s.mediaId])))
      // Before the row: if the store fails, the next round finds the Group again.
      yield* store.remove(photoKey(groupId))
      // Roles, Sections, invites, bans, Connections, links, settings and the parked rows go with it. Its sticker packs
      // are nobody's then; a sticker someone sent elsewhere or saved keeps showing (migration 0046).
      yield* sql`DELETE FROM groups WHERE id = ${groupId}`
    }),
  )
})

/**
 * Removes the Groups that were deleted DELETED_GROUP_MS ago or longer, with everything in them, and nothing else: only
 * `deleted_groups` names a Group here. One that fails is logged and tried again next round. Returns how many went.
 */
export const purgeGroups = Effect.fn("purgeGroups")(function* () {
  const sql = yield* SqlClient.SqlClient
  const home = yield* (yield* Workspace).homeGroupId
  const cutoff = (yield* now) - DELETED_GROUP_MS
  const due = yield* sql<{ id: GroupId }>`
    SELECT deleted_group_id AS id FROM deleted_groups
    WHERE deleted_at <= ${cutoff} AND deleted_group_id IS DISTINCT FROM ${home}::text ORDER BY deleted_at`
  let gone = 0
  for (const { id } of due) {
    const done = yield* purgeGroup(id, cutoff).pipe(
      Effect.catchCause((cause) =>
        Effect.logError(`removing the deleted Group ${id} failed`, cause).pipe(Effect.as(false)),
      ),
    )
    if (done) gone++
  }
  // Also what an earlier round could not take out of the store.
  yield* emptyTrash()
  return gone
}, Effect.orDie)

/** On whichever runner owns the singleton. */
export const GroupPurger = Singleton.make("GroupPurger", everyHour(purgeGroups(), "removing deleted Groups"))
