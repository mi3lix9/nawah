import { Forbidden, type BotId, type GroupId, type GroupMember, type GroupRole, type PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import type { LiveEvents } from "../events/LiveEvents.ts"
import type { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { asMember, now } from "../util.ts"
import type { GroupNotices } from "./GroupNotices.ts"

// The rows behind joining and leaving a Group, for a transaction of the caller, who checks permissions and tells people.

type Sql = SqlClient.SqlClient

export const memberPersons = (sql: Sql, groupId: GroupId) =>
  sql<{ memberId: PersonId }>`
    SELECT member_id FROM group_members WHERE group_id = ${groupId} AND member_id LIKE 'p\\_%'`.pipe(
    Effect.map((rows) => rows.map((r) => r.memberId)),
    Effect.orDie,
  )

/**
 * Locks several Groups for the transaction, in the one order everybody takes them: the main one first, then by id. So
 * two people leaving the company, or a Bot moving between Groups, never wait for each other in a circle.
 */
export const lockGroups = (sql: Sql, main: GroupId | null, ids: ReadonlyArray<GroupId>, how: "UPDATE" | "SHARE") =>
  Effect.forEach(
    [...new Set(ids)].sort((a, b) => (a === main ? -1 : b === main ? 1 : a < b ? -1 : 1)),
    (id) => sql`SELECT 1 FROM groups WHERE id = ${id} FOR ${sql.unsafe(how)}`,
    { discard: true },
  ).pipe(Effect.orDie)

/** null: already a member, or the Group was deleted just now. `addedBy`: who put them in; null when they came by themselves. */
export const joinRows = Effect.fnUntraced(function* (
  sql: Sql,
  permissions: GroupPermissions["Service"],
  groupId: GroupId,
  memberId: string,
  role: GroupRole,
  addedBy: PersonId | null,
) {
  yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR SHARE`
  const [deleted] = yield* sql`SELECT 1 FROM deleted_groups WHERE deleted_group_id = ${groupId}`
  if (deleted) return null
  const t = yield* now
  const rows = yield* sql`
    INSERT INTO group_members (group_id, member_id, role, joined_at, added_by) VALUES (${groupId}, ${memberId}, ${role}, ${t}, ${addedBy})
    ON CONFLICT DO NOTHING RETURNING member_id`
  if (rows.length === 0) return null
  // Every room they may view (all of them, until rooms have overwrites); every message in it is unread.
  yield* permissions.syncMember(groupId, memberId, { newcomers: "from-start" })
  return { groupId, memberId: asMember(memberId), role, joinedAt: t, roleIds: [] } satisfies GroupMember
}, Effect.orDie)

/** What the owner chose for the Bot here ends with its stay. The admins' limit and the Bot's notes wait for its return. */
const clearPlace = (sql: Sql, groupId: GroupId, memberId: string) =>
  sql`UPDATE bot_places SET mode = NULL, member_mode = NULL, reply_in = NULL, use_access = NULL, instructions = ''
      WHERE group_id = ${groupId} AND bot_id = ${memberId}`.pipe(Effect.orDie)

/** A Bot joins, unless it is banned there. */
export const joinBotRows = Effect.fnUntraced(function* (
  sql: Sql,
  permissions: GroupPermissions["Service"],
  groupId: GroupId,
  botId: BotId,
  addedBy: PersonId,
) {
  const [banned] = yield* sql`SELECT 1 FROM group_bans WHERE group_id = ${groupId} AND member_id = ${botId}`.pipe(
    Effect.orDie,
  )
  if (banned) return yield* new Forbidden({ message: "This Bot is banned from the Group" })
  const member = yield* joinRows(sql, permissions, groupId, botId, "member", addedBy)
  // Nothing from an earlier stay counts, however it got left behind.
  if (member !== null) yield* clearPlace(sql, groupId, botId)
  return member
})

/** After the commit: the Group's people hear that `me` brought a Bot in. */
export const tellBotJoined = Effect.fnUntraced(function* (
  sql: Sql,
  events: LiveEvents["Service"],
  notices: GroupNotices["Service"],
  me: PersonId,
  member: GroupMember,
) {
  yield* events.publish(yield* memberPersons(sql, member.groupId), { _tag: "MemberChanged", member, removed: false })
  yield* notices.post(member.groupId, { type: "added", actor: asMember(me), member: member.memberId })
})

export const dropRows = Effect.fnUntraced(function* (sql: Sql, groupId: GroupId, memberId: string) {
  // Waits for a room being created (it holds FOR UPDATE), so that room's participants are deleted below too.
  yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR SHARE`
  yield* sql`DELETE FROM group_members WHERE group_id = ${groupId} AND member_id = ${memberId}`
  yield* sql`DELETE FROM participants WHERE member_id = ${memberId}
             AND conversation_id IN (SELECT conversation_id FROM rooms WHERE group_id = ${groupId})`
  yield* sql`DELETE FROM group_overwrites WHERE group_id = ${groupId} AND target_kind = 'member' AND target_id = ${memberId}`
  yield* sql`DELETE FROM inbox_items WHERE person_id = ${memberId}
             AND conversation_id IN (SELECT conversation_id FROM rooms WHERE group_id = ${groupId})`
  yield* clearPlace(sql, groupId, memberId)
}, Effect.orDie)

/** The `MemberChanged` payload of someone who left. */
export const goneMember = (groupId: GroupId, memberId: string, at: number): GroupMember => ({
  groupId,
  memberId: asMember(memberId),
  role: "member",
  joinedAt: at,
  roleIds: [],
})
