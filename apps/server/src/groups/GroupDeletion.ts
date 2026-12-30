import {
  DELETED_GROUP_MS,
  Forbidden,
  NotFound,
  type BotId,
  type DeletedGroup,
  type Group,
  type GroupId,
  type PersonId,
  type RoomId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { memberPersons } from "./membership.ts"
import { park, unpark } from "./parking.ts"

/** Who has to hear of it beyond the live events: `settleBots` stops the Bots' turns, StickerService tells the people. */
export interface Moved {
  readonly people: ReadonlyArray<PersonId>
  readonly bots: ReadonlyArray<BotId>
}

interface Row {
  readonly id: GroupId
  readonly name: string
  readonly ownerId: PersonId
  readonly photoUpdatedAt: number | null
  readonly createdAt: number
  readonly deletedAt: number
}

const toDeleted = ({ deletedAt, ...group }: Row): DeletedGroup => ({
  group,
  deletedAt,
  goneAt: deletedAt + DELETED_GROUP_MS,
})

/**
 * In a transaction that holds the Group's row FOR UPDATE: it is deleted, as of `at`. Joins, role changes and new rooms
 * take that lock too: each is over by now, or finds nobody in the Group. Null when it was deleted before.
 */
export const takeApart = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, groupId: GroupId, at: number) {
  const first = yield* sql`
    INSERT INTO deleted_groups (deleted_group_id, deleted_at) VALUES (${groupId}, ${at})
    ON CONFLICT DO NOTHING RETURNING deleted_group_id`
  if (first.length === 0) return null
  const people = yield* memberPersons(sql, groupId)
  // Its Bots, and those that are answering here as guests.
  const bots = yield* sql<{ id: BotId }>`
    SELECT member_id AS id FROM group_members WHERE group_id = ${groupId} AND member_id LIKE 'b\\_%'
    UNION
    SELECT t.bot_id FROM bot_turns t JOIN conversations c ON c.id = t.conversation_id
    WHERE c.group_id = ${groupId} AND t.state IN ('queued', 'starting', 'running', 'awaiting-approval')`
  yield* park(sql, groupId)
  return { people, bots: bots.map((b) => b.id) } satisfies Moved
})

/**
 * Deleting a Group and bringing it back (migration 0056). A deleted Group has no members and no participants, and
 * `Workspace.groupShown` hides it, so everything asked about it answers as if it never was. GroupPurger removes it.
 */
export class GroupDeletion extends Context.Service<
  GroupDeletion,
  {
    /** Owner only, never the workspace's Group. Gone for everyone when it returns. */
    remove(me: PersonId, groupId: GroupId): Effect.Effect<Moved & { deleted: DeletedGroup }, NotFound | Forbidden>
    /** The Groups `me` owns that are deleted and can still be brought back, the last deleted first. */
    list(me: PersonId): Effect.Effect<Array<DeletedGroup>>
    /** Owner only, until DELETED_GROUP_MS after it was deleted. */
    restore(me: PersonId, groupId: GroupId): Effect.Effect<Moved & { group: Group }, NotFound>
  }
>()("@nawah/server/groups/GroupDeletion") {
  static readonly layer = Layer.effect(
    GroupDeletion,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const permissions = yield* GroupPermissions
      const conversations = yield* ConversationService
      const events = yield* LiveEvents

      /** What `me` may bring back: theirs, and not over its time. None in a workspace, which shows only its own Group. */
      const mine = Effect.fnUntraced(function* (me: PersonId, groupId: GroupId | null) {
        if ((yield* workspace.homeGroupId) !== null) return []
        return yield* sql<Row>`
          SELECT g.id, g.name, g.owner_id, g.photo_updated_at, g.created_at, d.deleted_at
          FROM deleted_groups d JOIN groups g ON g.id = d.deleted_group_id
          WHERE g.owner_id = ${me} AND d.deleted_at > ${(yield* now) - DELETED_GROUP_MS}
            AND (${groupId}::text IS NULL OR g.id = ${groupId})
          ORDER BY d.deleted_at DESC, g.id`
      }, Effect.orDie)

      const notOwner = new Forbidden({ message: "Only the owner can delete this Group" })

      const remove = Effect.fn("GroupDeletion.remove")(function* (me: PersonId, groupId: GroupId) {
        if (!(yield* permissions.requireMember(groupId, me)).isOwner) return yield* notOwner
        if ((yield* workspace.homeGroupId) === groupId)
          return yield* new Forbidden({ message: "A workspace's Group can't be deleted" })
        const t = yield* now
        const moved = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const [g] = yield* sql<{ ownerId: string }>`
                SELECT owner_id FROM groups WHERE id = ${groupId} FOR UPDATE`
              if (g?.ownerId !== me) return yield* notOwner
              const moved = yield* takeApart(sql, groupId, t)
              return moved ?? (yield* new NotFound({ what: "group", id: groupId }))
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* events.publish(moved.people, { _tag: "HomeRowRemoved", conversationId: null, groupId })
        const [row] = yield* mine(me, groupId)
        return { ...moved, deleted: toDeleted(row!) }
      }, Effect.uninterruptible)

      const list = Effect.fn("GroupDeletion.list")(function* (me: PersonId) {
        return (yield* mine(me, null)).map(toDeleted)
      })

      const restore = Effect.fn("GroupDeletion.restore")(function* (me: PersonId, groupId: GroupId) {
        const [row] = yield* mine(me, groupId)
        if (!row) return yield* new NotFound({ what: "group", id: groupId })
        const moved = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`
              yield* unpark(sql, groupId)
              // Last: the parked rows go with it. None: someone else brought it back, or its time ended just now.
              const back = yield* sql`
                DELETE FROM deleted_groups
                WHERE deleted_group_id = ${groupId} AND deleted_at > ${(yield* now) - DELETED_GROUP_MS}
                RETURNING deleted_group_id`
              if (back.length === 0) return yield* new NotFound({ what: "group", id: groupId })
              // Who sees which room, from the roles as they are now.
              for (const r of yield* sql<{ id: RoomId }>`SELECT id FROM rooms WHERE group_id = ${groupId}`)
                yield* permissions.syncRoom(r.id)
              const bots = yield* sql<{ id: BotId }>`
                SELECT member_id AS id FROM group_members WHERE group_id = ${groupId} AND member_id LIKE 'b\\_%'`
              return { people: yield* memberPersons(sql, groupId), bots: bots.map((b) => b.id) }
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* Effect.forEach(
          moved.people,
          (p) =>
            conversations
              .groupRow(p, groupId)
              .pipe(
                Effect.flatMap((home) =>
                  home ? events.publish([p], { _tag: "HomeRowUpserted", row: home }) : Effect.void,
                ),
              ),
          { discard: true },
        )
        return { ...moved, group: toDeleted(row).group }
      }, Effect.uninterruptible)

      return GroupDeletion.of({ remove, list, restore })
    }),
  )
}
