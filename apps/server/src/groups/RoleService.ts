import {
  ALL_PERMISSION_BITS,
  Conflict,
  Forbidden,
  fromBits,
  Invalid,
  MAX_ROLES,
  NotFound,
  bitOf,
  toBits,
  type Group,
  type GroupId,
  type GroupMember,
  type MemberId,
  type PermissionSet,
  type PersonId,
  type Role,
  type RoleId,
  type RoomId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { GroupPermissions, inGroup, requireFlag, type RoomSync } from "../permissions/GroupPermissions.ts"
import { asMember, newId, now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { GroupEvents } from "./GroupEvents.ts"
import { GroupNotices } from "./GroupNotices.ts"
import { handOver, tellHandOver } from "./ownership.ts"

interface RoleRow {
  readonly id: string
  readonly groupId: string
  readonly name: string
  readonly color: string | null
  readonly position: number
  readonly permissions: string
  readonly mentionable: boolean
  readonly hoist: boolean
  readonly everyone: boolean
}

const ROLE_COLUMNS =
  "id, group_id, name, color, position, permissions::text AS permissions, mentionable, hoist, everyone"

export const toRole = (r: RoleRow): Role => ({
  id: r.id as RoleId,
  groupId: r.groupId as GroupId,
  name: r.name,
  color: r.color,
  position: r.position,
  permissions: fromBits(BigInt(r.permissions)),
  mentionable: r.mentionable,
  hoist: r.hoist,
  everyone: r.everyone,
})

/** Names a Group mention already means. */
const RESERVED_NAMES = new Set(["everyone", "@everyone", "room", "@room"])

export interface NewRole {
  readonly name: string
  readonly color: string | null
  readonly permissions: PermissionSet
  readonly mentionable: boolean
  readonly hoist: boolean
}

export interface RolePatch {
  readonly name?: string
  readonly color?: string | null
  readonly permissions?: PermissionSet
  readonly mentionable?: boolean
  readonly hoist?: boolean
}

type RoleFailure = NotFound | Forbidden | Invalid | Conflict

export class RoleService extends Context.Service<
  RoleService,
  {
    /** `@everyone` first, then by position. Members only. */
    list(me: PersonId, groupId: GroupId): Effect.Effect<Array<Role>, NotFound | Forbidden>
    create(me: PersonId, groupId: GroupId, fields: NewRole): Effect.Effect<Role, RoleFailure>
    update(me: PersonId, roleId: RoleId, patch: RolePatch): Effect.Effect<Role, RoleFailure>
    remove(me: PersonId, roleId: RoleId): Effect.Effect<void, RoleFailure>
    /** Answers every role of the Group after the move. */
    move(me: PersonId, roleId: RoleId, position: number): Effect.Effect<Array<Role>, RoleFailure>
    /** `on` gives the role to the member, otherwise takes it away. */
    assign(
      me: PersonId,
      groupId: GroupId,
      /** A person is a member too. */
      memberId: MemberId | PersonId,
      roleId: RoleId,
      on: boolean,
    ): Effect.Effect<GroupMember, RoleFailure>
    transferOwnership(me: PersonId, groupId: GroupId, personId: PersonId): Effect.Effect<Group, RoleFailure>
    /** The same, whoever owns it now. No permission check: callers decide. */
    setOwner(groupId: GroupId, personId: PersonId): Effect.Effect<Group, NotFound | Forbidden>
  }
>()("@nawah/server/groups/RoleService") {
  static readonly layer = Layer.effect(
    RoleService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const permissions = yield* GroupPermissions
      const groupEvents = yield* GroupEvents
      const notices = yield* GroupNotices

      const notOwner = new Forbidden({ message: "Only the owner can transfer ownership" })

      const loadRole = Effect.fnUntraced(function* (roleId: string) {
        const [row] =
          yield* sql<RoleRow>`SELECT ${sql.unsafe(ROLE_COLUMNS)} FROM group_roles WHERE id = ${roleId}`.pipe(
            Effect.orDie,
          )
        if (!row) return yield* new NotFound({ what: "role", id: roleId })
        return row
      })

      const allRoles = (groupId: string) =>
        sql<RoleRow>`SELECT ${sql.unsafe(ROLE_COLUMNS)} FROM group_roles WHERE group_id = ${groupId} ORDER BY position`.pipe(
          Effect.map((rows) => rows.map(toRole)),
          Effect.orDie,
        )

      /** What the actor needs to manage roles: the flag, the bits they hold, and their place in the hierarchy. */
      const actor = Effect.fnUntraced(function* (me: PersonId, groupId: GroupId) {
        const set = yield* permissions.require(inGroup(groupId), me, "ManageRoles")
        const top = yield* permissions.topPosition(groupId, me)
        return { held: toBits(set) & ALL_PERMISSION_BITS, top }
      })

      const checkName = Effect.fnUntraced(function* (groupId: string, name: string, except: string | null) {
        if (RESERVED_NAMES.has(name.trim().toLowerCase()))
          return yield* new Invalid({ message: "This name is used by a Group mention" })
        const taken = yield* sql`
          SELECT 1 FROM group_roles WHERE group_id = ${groupId} AND lower(name) = lower(${name}) AND id IS DISTINCT FROM ${except}`.pipe(
          Effect.orDie,
        )
        if (taken.length > 0) return yield* new Conflict({ message: "A role with this name exists" })
      })

      /** Every room, in the caller's transaction: who sees what after a change of bits or roles. */
      const syncAllRooms = Effect.fnUntraced(function* (groupId: string) {
        const rooms = yield* sql<{ id: string }>`SELECT id FROM rooms WHERE group_id = ${groupId}`
        const syncs: Array<RoomSync> = []
        for (const r of rooms) {
          const s = yield* permissions.syncRoom(r.id as RoomId).pipe(Effect.orDie)
          if (s.added.length + s.removed.length > 0) syncs.push(s)
        }
        return syncs
      })

      /**
       * Runs `body` in a transaction that holds the Group's lock first: every read the checks and the change make
       * happens after it, so two role changes can't both pass on what the other is about to change.
       */
      const locked = <A, E, R>(groupId: string, body: Effect.Effect<A, E, R>) =>
        sql
          .withTransaction(Effect.andThen(sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`, body))
          .pipe(Effect.catchTag("SqlError", Effect.die))

      /** `group_members.role` from the roles each holds, in one statement (`roleLabel` in SQL); the ones whose label changed. `null`: every member. */
      const relabel = Effect.fnUntraced(function* (groupId: string, memberIds: ReadonlyArray<string> | null) {
        if (memberIds !== null && memberIds.length === 0) return [] as Array<string>
        const admin = bitOf("Administrator").toString()
        const manageRoles = bitOf("ManageRoles").toString()
        const manageRooms = bitOf("ManageRooms").toString()
        const rows = yield* sql<{ memberId: string }>`
          WITH bits AS (
            SELECT gm.member_id, (g.owner_id = gm.member_id) AS is_owner,
                   COALESCE((SELECT permissions FROM group_roles WHERE group_id = gm.group_id AND everyone), 0)
                   | COALESCE(bit_or(r.permissions), 0) AS bits
            FROM group_members gm JOIN groups g ON g.id = gm.group_id
            LEFT JOIN group_member_roles mr ON mr.group_id = gm.group_id AND mr.member_id = gm.member_id
            LEFT JOIN group_roles r ON r.id = mr.role_id
            WHERE gm.group_id = ${groupId} ${memberIds === null ? sql`` : sql`AND ${sql.in("gm.member_id", memberIds)}`}
            GROUP BY gm.group_id, gm.member_id, g.owner_id),
          labels AS (
            SELECT member_id, CASE WHEN is_owner THEN 'owner'
              WHEN (bits & ${admin}::bigint) <> 0 OR ((bits & ${manageRoles}::bigint) <> 0 AND (bits & ${manageRooms}::bigint) <> 0) THEN 'admin'
              ELSE 'member' END AS label FROM bits)
          UPDATE group_members gm SET role = l.label FROM labels l
          WHERE gm.group_id = ${groupId} AND gm.member_id = l.member_id AND gm.role IS DISTINCT FROM l.label
          RETURNING gm.member_id`.pipe(Effect.orDie)
        return rows.map((r) => r.memberId)
      })

      /** After the commit of a change that moved bits: everyone gets the Group, and the rooms that moved are announced. */
      const announceAll = Effect.fnUntraced(function* (
        groupId: GroupId,
        syncs: ReadonlyArray<RoomSync>,
        relabelled: ReadonlyArray<string>,
      ) {
        yield* groupEvents.publish(groupId)
        yield* groupEvents.afterSync(groupId, syncs)
        for (const m of relabelled) yield* groupEvents.memberChanged(groupId, m as MemberId)
      })

      const list = Effect.fn("RoleService.list")(function* (me: PersonId, groupId: GroupId) {
        yield* permissions.requireMember(groupId, me)
        return yield* allRoles(groupId)
      })

      const create = Effect.fn("RoleService.create")(function* (me: PersonId, groupId: GroupId, fields: NewRole) {
        const t = yield* now
        const id = newId("ro") as RoleId
        yield* locked(
          groupId,
          Effect.gen(function* () {
            const { held, top } = yield* actor(me, groupId)
            // A new role lands just above `@everyone`: an actor whose top is `@everyone` would sit below it.
            if (top < 1 && !(held & bitOf("Administrator")))
              return yield* new Forbidden({ message: "You can only create roles below your highest role" })
            const bits = toBits(fields.permissions)
            if (bits & ~held)
              return yield* new Forbidden({ message: "You can only give permissions you hold yourself" })
            yield* checkName(groupId, fields.name, null)
            const [{ n }] = (yield* sql<{ n: number }>`
              SELECT count(*)::int AS n FROM group_roles WHERE group_id = ${groupId}`) as [{ n: number }]
            if (n >= MAX_ROLES) return yield* new Invalid({ message: `A Group has at most ${MAX_ROLES} roles` })
            // Just above `@everyone`, so below everything the maker can hold; the rest move up one.
            yield* sql`UPDATE group_roles SET position = position + 1 WHERE group_id = ${groupId} AND position >= 1`
            yield* sql`
              INSERT INTO group_roles (id, group_id, name, color, position, permissions, mentionable, hoist, created_at)
              VALUES (${id}, ${groupId}, ${fields.name}, ${fields.color}, 1, ${bits.toString()}::bigint,
                      ${fields.mentionable}, ${fields.hoist}, ${t})`
          }),
        )
        yield* groupEvents.publish(groupId)
        return toRole(yield* loadRole(id))
      })

      const update = Effect.fn("RoleService.update")(function* (me: PersonId, roleId: RoleId, patch: RolePatch) {
        const groupId = (yield* loadRole(roleId)).groupId as GroupId
        const outcome = yield* locked(
          groupId,
          Effect.gen(function* () {
            // Everything is read after the lock: the role, and what the actor holds now.
            const role = yield* loadRole(roleId)
            const { held, top } = yield* actor(me, groupId)
            // `@everyone` sits at 0 below every role and is edited by anyone who manages roles.
            if (!role.everyone && !(role.position < top))
              return yield* new Forbidden({ message: "You can only edit roles below your highest role" })
            if (role.everyone && patch.name !== undefined && patch.name !== role.name)
              return yield* new Invalid({ message: "@everyone can't be renamed" })
            const oldBits = BigInt(role.permissions)
            const newBits = patch.permissions === undefined ? oldBits : toBits(patch.permissions)
            if (newBits & ~oldBits & ~held)
              return yield* new Forbidden({ message: "You can only give permissions you hold yourself" })
            if (patch.name !== undefined && !role.everyone) yield* checkName(groupId, patch.name, roleId)
            const next = {
              name: role.everyone ? role.name : (patch.name ?? role.name),
              color: patch.color === undefined ? role.color : patch.color,
              mentionable: role.everyone ? false : (patch.mentionable ?? role.mentionable),
              hoist: role.everyone ? false : (patch.hoist ?? role.hoist),
            }
            yield* sql`
              UPDATE group_roles SET name = ${next.name}, color = ${next.color}, mentionable = ${next.mentionable},
                     hoist = ${next.hoist}, permissions = ${newBits.toString()}::bigint WHERE id = ${roleId}`
            if (newBits === oldBits) return { syncs: [] as Array<RoomSync>, relabelled: [] as Array<string> }
            const syncs = yield* syncAllRooms(groupId)
            yield* groupEvents.purgeInbox(syncs)
            // `@everyone` is held by every member: relabel them all in one statement.
            const relabelled = yield* relabel(
              groupId,
              role.everyone
                ? null
                : (yield* sql<{
                    memberId: string
                  }>`SELECT member_id FROM group_member_roles WHERE role_id = ${roleId}`).map((h) => h.memberId),
            )
            return { syncs, relabelled }
          }),
        )
        yield* announceAll(groupId, outcome.syncs, outcome.relabelled)
        return toRole(yield* loadRole(roleId))
      })

      const remove = Effect.fn("RoleService.remove")(function* (me: PersonId, roleId: RoleId) {
        const groupId = (yield* loadRole(roleId)).groupId as GroupId
        const outcome = yield* locked(
          groupId,
          Effect.gen(function* () {
            const role = yield* loadRole(roleId)
            const { top } = yield* actor(me, groupId)
            if (role.everyone) return yield* new Invalid({ message: "@everyone can't be deleted" })
            if (!(role.position < top))
              return yield* new Forbidden({ message: "You can only delete roles below your highest role" })
            const holders = yield* sql<{
              memberId: string
            }>`SELECT member_id FROM group_member_roles WHERE role_id = ${roleId}`
            yield* sql`DELETE FROM group_overwrites WHERE group_id = ${groupId} AND target_kind = 'role' AND target_id = ${roleId}`
            yield* sql`DELETE FROM group_roles WHERE id = ${roleId}`
            yield* sql`
              UPDATE group_roles r SET position = n.rn - 1
              FROM (SELECT id, row_number() OVER (ORDER BY position) AS rn FROM group_roles WHERE group_id = ${groupId}) n
              WHERE r.id = n.id`
            const syncs = yield* syncAllRooms(groupId)
            yield* groupEvents.purgeInbox(syncs)
            const relabelled = yield* relabel(
              groupId,
              holders.map((h) => h.memberId),
            )
            return { syncs, relabelled }
          }),
        )
        yield* announceAll(groupId, outcome.syncs, outcome.relabelled)
      })

      const move = Effect.fn("RoleService.move")(function* (me: PersonId, roleId: RoleId, position: number) {
        const groupId = (yield* loadRole(roleId)).groupId as GroupId
        yield* locked(
          groupId,
          Effect.gen(function* () {
            const role = yield* loadRole(roleId)
            const { top } = yield* actor(me, groupId)
            if (role.everyone) return yield* new Invalid({ message: "@everyone stays at the bottom" })
            if (!(role.position < top))
              return yield* new Forbidden({ message: "You can only move roles below your highest role" })
            if (!(position < top))
              return yield* new Forbidden({ message: "You can only move a role to a place below your highest role" })
            const ordered = (yield* sql<{ id: string }>`
              SELECT id FROM group_roles WHERE group_id = ${groupId} AND NOT everyone ORDER BY position`).map(
              (r) => r.id,
            )
            const without = ordered.filter((id) => id !== roleId)
            without.splice(Math.min(Math.max(position, 1), ordered.length) - 1, 0, roleId)
            // The unique position is deferred, so the renumbering may pass through duplicates.
            for (const [i, id] of without.entries())
              yield* sql`UPDATE group_roles SET position = ${i + 1} WHERE id = ${id}`
          }),
        )
        yield* groupEvents.publish(groupId)
        return yield* allRoles(groupId)
      })

      const assign = Effect.fn("RoleService.assign")(function* (
        me: PersonId,
        groupId: GroupId,
        memberId: MemberId | PersonId,
        roleId: RoleId,
        on: boolean,
      ) {
        const { syncs, moved, roleName } = yield* locked(
          groupId,
          Effect.gen(function* () {
            const { held, top } = yield* actor(me, groupId)
            const role = yield* loadRole(roleId)
            if (role.groupId !== groupId) return yield* new NotFound({ what: "role", id: roleId })
            if (role.everyone) return yield* new Invalid({ message: "Everyone holds @everyone" })
            if (!(role.position < top))
              return yield* new Forbidden({ message: "You can only give or take roles below your highest role" })
            if (on && BigInt(role.permissions) & ~held)
              return yield* new Forbidden({ message: "You can only give permissions you hold yourself" })
            if ((memberId as string).startsWith("b_")) yield* requireFlag(fromBits(held), "ManageBots")
            const [member] =
              yield* sql`SELECT 1 FROM group_members WHERE group_id = ${groupId} AND member_id = ${memberId}`
            if (!member) return yield* new NotFound({ what: "member", id: memberId })
            const moved = on
              ? yield* sql`INSERT INTO group_member_roles (group_id, member_id, role_id) VALUES (${groupId}, ${memberId}, ${roleId})
                           ON CONFLICT DO NOTHING RETURNING role_id`
              : yield* sql`DELETE FROM group_member_roles WHERE group_id = ${groupId} AND member_id = ${memberId} AND role_id = ${roleId}
                           RETURNING role_id`
            yield* permissions.syncMemberRole(groupId, memberId).pipe(Effect.orDie)
            const out = yield* permissions.syncMember(groupId, memberId)
            yield* groupEvents.purgeInbox(out)
            return { syncs: out, moved: moved.length > 0, roleName: role.name }
          }),
        )
        const changed = yield* groupEvents.memberChanged(groupId, asMember(memberId))
        yield* groupEvents.afterSync(groupId, syncs)
        if (moved)
          yield* notices.post(groupId, {
            type: "role",
            actor: asMember(me),
            member: asMember(memberId),
            role: roleName,
            on,
          })
        // What they may do changed even when no room moved: their app asks `groups.get` again on this.
        if ((memberId as string).startsWith("p_"))
          yield* groupEvents.publishTo(groupId, [memberId as unknown as PersonId])
        return changed
      })

      /** `me`: who must own it now; null when that was not the question. */
      const changeOwner = Effect.fnUntraced(function* (groupId: GroupId, personId: PersonId, me: PersonId | null) {
        const { was, syncs } = yield* locked(
          groupId,
          Effect.gen(function* () {
            // Read after the lock: the owner or the new one may have left just now.
            const [g] = yield* sql<{ ownerId: PersonId; inside: boolean }>`
              SELECT g.owner_id, EXISTS (SELECT 1 FROM group_members gm
                WHERE gm.group_id = g.id AND gm.member_id = ${personId} AND gm.member_id LIKE 'p\\_%'
                  AND ${workspace.isMember(sql`gm.member_id`)}) AS inside
              FROM groups g WHERE g.id = ${groupId} AND ${workspace.groupShown(sql`g.id`)}`
            if (!g) return yield* new NotFound({ what: "group", id: groupId })
            if (me !== null && g.ownerId !== me) return yield* notOwner
            // Held: whoever is deleting their account right now can't get it.
            const there = yield* sql`SELECT 1 FROM people WHERE id = ${personId} FOR KEY SHARE`
            if (!g.inside || there.length === 0) return yield* new NotFound({ what: "member", id: personId })
            const same = g.ownerId === personId
            return {
              was: g.ownerId,
              syncs: same ? [] : yield* handOver(sql, permissions, groupEvents, groupId, g.ownerId, personId),
            }
          }),
        )
        return yield* tellHandOver(groupEvents, groupId, was === personId ? null : was, personId, syncs)
      })

      const transferOwnership = Effect.fn("RoleService.transferOwnership")(function* (
        me: PersonId,
        groupId: GroupId,
        personId: PersonId,
      ) {
        const { isOwner } = yield* permissions.requireMember(groupId, me)
        if (!isOwner) return yield* notOwner
        if (personId === me) return yield* new Invalid({ message: "You already own this Group" })
        return yield* changeOwner(groupId, personId, me)
      })

      const setOwner = Effect.fn("RoleService.setOwner")((groupId: GroupId, personId: PersonId) =>
        changeOwner(groupId, personId, null),
      )

      return RoleService.of({ list, create, update, remove, move, assign, transferOwnership, setOwner })
    }),
  )
}
