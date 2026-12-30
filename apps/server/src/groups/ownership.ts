import type { GroupId, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import type { GroupPermissions, RoomSync } from "../permissions/GroupPermissions.ts"
import { asMember } from "../util.ts"
import type { Workspace } from "../workspace/Workspace.ts"
import type { GroupEvents } from "./GroupEvents.ts"

// A Group's new owner, for a caller who checked that it may be. `from`: the old owner, null when they left the Group.

type Sql = SqlClient.SqlClient

/** In a transaction that holds the Group's row lock. */
export const handOver = Effect.fnUntraced(function* (
  sql: Sql,
  permissions: GroupPermissions["Service"],
  groupEvents: GroupEvents["Service"],
  groupId: GroupId,
  from: PersonId | null,
  to: PersonId,
) {
  yield* sql`UPDATE groups SET owner_id = ${to} WHERE id = ${groupId}`
  const both = from === null ? [to] : [from, to]
  for (const p of both) yield* permissions.syncMemberRole(groupId, p)
  const syncs: Array<RoomSync> = []
  for (const p of both) syncs.push(...(yield* permissions.syncMember(groupId, p)))
  yield* groupEvents.purgeInbox(syncs)
  return syncs
}, Effect.orDie)

/** After the commit: the Group's people hear who owns it. */
export const tellHandOver = Effect.fnUntraced(function* (
  groupEvents: GroupEvents["Service"],
  groupId: GroupId,
  from: PersonId | null,
  to: PersonId,
  syncs: ReadonlyArray<RoomSync>,
) {
  const group = yield* groupEvents.publish(groupId)
  yield* groupEvents.afterSync(groupId, syncs)
  if (from !== null) yield* groupEvents.memberChanged(groupId, asMember(from))
  yield* groupEvents.memberChanged(groupId, asMember(to))
  return group
})

/**
 * Who gets a Group whose owner left it: the person with the highest role, then who joined first. Someone who isn't in
 * the workspace (from before it was one) only when nobody else is left. Never a Bot; null without people.
 */
export const nextOwner = (sql: Sql, workspace: Workspace["Service"], groupId: GroupId) =>
  sql<{ id: PersonId }>`
    SELECT gm.member_id AS id FROM group_members gm
      LEFT JOIN group_member_roles mr ON mr.group_id = gm.group_id AND mr.member_id = gm.member_id
      LEFT JOIN group_roles r ON r.id = mr.role_id
    WHERE gm.group_id = ${groupId} AND gm.member_id LIKE 'p\\_%'
    GROUP BY gm.member_id, gm.joined_at
    ORDER BY ${workspace.isMember(sql`gm.member_id`)} DESC, COALESCE(max(r.position), 0) DESC, gm.joined_at, gm.member_id
    LIMIT 1`.pipe(
    Effect.map((rows) => rows[0]?.id ?? null),
    Effect.orDie,
  )
