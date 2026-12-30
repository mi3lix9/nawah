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
import { ownerParked, putAway, unpark } from "./parking.ts"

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
 * Deleting a Group and bringing it back (migration 0056). A deleted Group has no members and no participants, and
 * `Workspace.groupShown` hides it, so everything asked about it answers as if it never was. GroupPurger removes it.
 */
export class GroupDeletion extends Context.Service<
  GroupDeletion,
  {
    /** Owner only, never the workspace's Group. Gone for everyone when it returns. */
    remove(me: PersonId, groupId: GroupId): Effect.Effect<Moved & { deleted: DeletedGroup }, NotFound | Forbidden>
    /** The same for any Group but the workspace's main one. No permission check: callers decide. Its owner can bring it back. */
    removeAny(groupId: GroupId): Effect.Effect<Moved & { deleted: DeletedGroup }, NotFound | Forbidden>
    /** `removeAny` by a decision about a report: only an accepted appeal opens it again (`reopen`), never its owner. */
    close(groupId: GroupId, decisionId: string): Effect.Effect<Moved, NotFound | Forbidden>
    reopen(groupId: GroupId, decisionId: string): Effect.Effect<Moved, NotFound>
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

      /** What `me` may bring back: theirs, and not over its time. None in a workspace that shows only its main Group. */
      const mine = Effect.fnUntraced(function* (
        me: PersonId | null,
        groupId: GroupId | null,
        decisionId: string | null = null,
      ) {
        if (!workspace.otherGroups) return []
        return yield* sql<Row>`
          SELECT g.id, g.name, g.owner_id, g.photo_updated_at, g.created_at, d.deleted_at
          FROM deleted_groups d JOIN groups g ON g.id = d.deleted_group_id
          WHERE ${
            decisionId === null
              ? sql`g.owner_id = ${me} AND d.decision_id IS NULL AND d.deleted_at > ${(yield* now) - DELETED_GROUP_MS}`
              : sql`d.decision_id = ${decisionId}`
          } AND ${ownerParked(sql)}
            AND (${groupId}::text IS NULL OR g.id = ${groupId})
          ORDER BY d.deleted_at DESC, g.id`
      }, Effect.orDie)

      const notOwner = new Forbidden({ message: "Only the owner can delete this Group" })

      /** `me`: who must own it; null when that was not the question. */
      const away = Effect.fnUntraced(function* (groupId: GroupId, me: PersonId | null) {
        if ((yield* workspace.homeGroupId) === groupId)
          return yield* new Forbidden({ message: "A workspace's Group can't be deleted" })
        const t = yield* now
        const moved = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // Joins, role changes and new rooms take this lock too: each is over by now, or finds nobody in the Group.
              const [g] = yield* sql<Omit<Row, "deletedAt">>`
                SELECT id, name, owner_id, photo_updated_at, created_at FROM groups g
                WHERE id = ${groupId} AND ${workspace.groupShown(sql`g.id`)} FOR UPDATE`
              if (!g) return yield* new NotFound({ what: "group", id: groupId })
              if (me !== null && g.ownerId !== me) return yield* notOwner
              const gone = yield* putAway(sql, groupId, t)
              if (!gone) return yield* new NotFound({ what: "group", id: groupId })
              return { ...gone, deleted: toDeleted({ ...g, deletedAt: t }) }
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* events.publish(moved.people, { _tag: "HomeRowRemoved", conversationId: null, groupId })
        return moved
      })

      const remove = Effect.fn("GroupDeletion.remove")(function* (me: PersonId, groupId: GroupId) {
        if (!(yield* permissions.requireMember(groupId, me)).isOwner) return yield* notOwner
        return yield* away(groupId, me)
      }, Effect.uninterruptible)

      const removeAny = Effect.fn("GroupDeletion.removeAny")(
        (groupId: GroupId) => away(groupId, null),
        Effect.uninterruptible,
      )

      const close = Effect.fn("GroupDeletion.close")(function* (groupId: GroupId, decisionId: string) {
        const moved = yield* away(groupId, null)
        yield* sql`UPDATE deleted_groups SET decision_id = ${decisionId} WHERE deleted_group_id = ${groupId}`.pipe(
          Effect.orDie,
        )
        return moved
      }, Effect.uninterruptible)

      const list = Effect.fn("GroupDeletion.list")(function* (me: PersonId) {
        return (yield* mine(me, null)).map(toDeleted)
      })

      const bringBack = Effect.fnUntraced(function* (me: PersonId | null, groupId: GroupId, decisionId: string | null) {
        const moved = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`
              const [row] = yield* mine(me, groupId, decisionId)
              if (!row) return yield* new NotFound({ what: "group", id: groupId })
              yield* unpark(sql, workspace, groupId)
              // Last: the parked rows go with it. None: someone else brought it back, or its time ended just now.
              const back = yield* sql`
                DELETE FROM deleted_groups
                WHERE deleted_group_id = ${groupId}
                  AND (decision_id IS NOT NULL OR deleted_at > ${(yield* now) - DELETED_GROUP_MS})
                RETURNING deleted_group_id`
              if (back.length === 0) return yield* new NotFound({ what: "group", id: groupId })
              // Who sees which room, from the roles as they are now.
              for (const r of yield* sql<{ id: RoomId }>`SELECT id FROM rooms WHERE group_id = ${groupId}`)
                yield* permissions.syncRoom(r.id)
              const bots = yield* sql<{ id: BotId }>`
                SELECT member_id AS id FROM group_members WHERE group_id = ${groupId} AND member_id LIKE 'b\\_%'`
              return {
                people: yield* memberPersons(sql, groupId),
                bots: bots.map((b) => b.id),
                group: toDeleted(row).group,
              }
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
        return moved
      }, Effect.uninterruptible)

      const restore = Effect.fn("GroupDeletion.restore")((me: PersonId, groupId: GroupId) =>
        bringBack(me, groupId, null),
      )
      const reopen = Effect.fn("GroupDeletion.reopen")((groupId: GroupId, decisionId: string) =>
        bringBack(null, groupId, decisionId),
      )

      return GroupDeletion.of({ remove, removeAny, close, reopen, list, restore })
    }),
  )
}
