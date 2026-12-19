import {
  ALL_PERMISSION_BITS,
  Conflict,
  Forbidden,
  fromBits,
  Invalid,
  MAX_ROLES,
  NotFound,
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
import { GroupEvents } from "./GroupEvents.ts"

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
  }
>()("@nawah/server/groups/RoleService") {
  static readonly layer = Layer.effect(
    RoleService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const permissions = yield* GroupPermissions
      const groupEvents = yield* GroupEvents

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

      /** `group_members.role` for each; the ones whose label changed. */
      const relabel = Effect.fnUntraced(function* (groupId: string, memberIds: ReadonlyArray<string>) {
        if (memberIds.length === 0) return [] as Array<string>
        const before = new Map(
          (yield* sql<{ memberId: string; role: string }>`
            SELECT member_id, role FROM group_members WHERE group_id = ${groupId} AND ${sql.in("member_id", memberIds)}`).map(
            (r) => [r.memberId, r.role] as const,
          ),
        )
        const changed: Array<string> = []
        for (const m of memberIds) {
          const label = yield* permissions.syncMemberRole(groupId as GroupId, m).pipe(Effect.orDie)
          if (before.get(m) !== label) changed.push(m)
        }
        return changed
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
        const { held } = yield* actor(me, groupId)
        const bits = toBits(fields.permissions)
        if (bits & ~held) return yield* new Forbidden({ message: "You can only give permissions you hold yourself" })
        yield* checkName(groupId, fields.name, null)
        const t = yield* now
        const id = newId("ro") as RoleId
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`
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
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* groupEvents.publish(groupId)
        return toRole(yield* loadRole(id))
      })

      const update = Effect.fn("RoleService.update")(function* (me: PersonId, roleId: RoleId, patch: RolePatch) {
        const role = yield* loadRole(roleId)
        const groupId = role.groupId as GroupId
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
        const moved = newBits !== oldBits
        const outcome = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`
                UPDATE group_roles SET name = ${next.name}, color = ${next.color}, mentionable = ${next.mentionable},
                       hoist = ${next.hoist}, permissions = ${newBits.toString()}::bigint WHERE id = ${roleId}`
              if (!moved) return { syncs: [] as Array<RoomSync>, relabelled: [] as Array<string> }
              const holders = role.everyone
                ? yield* sql<{ memberId: string }>`SELECT member_id FROM group_members WHERE group_id = ${groupId}`
                : yield* sql<{ memberId: string }>`SELECT member_id FROM group_member_roles WHERE role_id = ${roleId}`
              const syncs = yield* syncAllRooms(groupId)
              yield* groupEvents.purgeInbox(syncs)
              const relabelled = yield* relabel(
                groupId,
                holders.map((h) => h.memberId),
              )
              return { syncs, relabelled }
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* announceAll(groupId, outcome.syncs, outcome.relabelled)
        return toRole(yield* loadRole(roleId))
      })

      const remove = Effect.fn("RoleService.remove")(function* (me: PersonId, roleId: RoleId) {
        const role = yield* loadRole(roleId)
        const groupId = role.groupId as GroupId
        const { top } = yield* actor(me, groupId)
        if (role.everyone) return yield* new Invalid({ message: "@everyone can't be deleted" })
        if (!(role.position < top))
          return yield* new Forbidden({ message: "You can only delete roles below your highest role" })
        const outcome = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`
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
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* announceAll(groupId, outcome.syncs, outcome.relabelled)
      })

      const move = Effect.fn("RoleService.move")(function* (me: PersonId, roleId: RoleId, position: number) {
        const role = yield* loadRole(roleId)
        const groupId = role.groupId as GroupId
        const { top } = yield* actor(me, groupId)
        if (role.everyone) return yield* new Invalid({ message: "@everyone stays at the bottom" })
        if (!(role.position < top))
          return yield* new Forbidden({ message: "You can only move roles below your highest role" })
        if (!(position < top))
          return yield* new Forbidden({ message: "You can only move a role to a place below your highest role" })
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`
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
          .pipe(Effect.catchTag("SqlError", Effect.die))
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
          yield* sql`SELECT 1 FROM group_members WHERE group_id = ${groupId} AND member_id = ${memberId}`.pipe(
            Effect.orDie,
          )
        if (!member) return yield* new NotFound({ what: "member", id: memberId })
        const syncs = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              if (on)
                yield* sql`INSERT INTO group_member_roles (group_id, member_id, role_id) VALUES (${groupId}, ${memberId}, ${roleId})
                           ON CONFLICT DO NOTHING`
              else
                yield* sql`DELETE FROM group_member_roles WHERE group_id = ${groupId} AND member_id = ${memberId} AND role_id = ${roleId}`
              yield* permissions.syncMemberRole(groupId, memberId).pipe(Effect.orDie)
              const out = yield* permissions.syncMember(groupId, memberId)
              yield* groupEvents.purgeInbox(out)
              return out
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        const changed = yield* groupEvents.memberChanged(groupId, asMember(memberId))
        yield* groupEvents.afterSync(groupId, syncs)
        // What they may do changed even when no room moved: their app asks `groups.get` again on this.
        if ((memberId as string).startsWith("p_"))
          yield* groupEvents.publishTo(groupId, [memberId as unknown as PersonId])
        return changed
      })

      const transferOwnership = Effect.fn("RoleService.transferOwnership")(function* (
        me: PersonId,
        groupId: GroupId,
        personId: PersonId,
      ) {
        const { isOwner } = yield* permissions.requireMember(groupId, me)
        if (!isOwner) return yield* new Forbidden({ message: "Only the owner can transfer ownership" })
        if (personId === me) return yield* new Invalid({ message: "You already own this Group" })
        const [target] =
          yield* sql`SELECT 1 FROM group_members WHERE group_id = ${groupId} AND member_id = ${personId}`.pipe(
            Effect.orDie,
          )
        if (!target || !(personId as string).startsWith("p_"))
          return yield* new NotFound({ what: "member", id: personId })
        const syncs = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`
              yield* sql`UPDATE groups SET owner_id = ${personId} WHERE id = ${groupId}`
              yield* permissions.syncMemberRole(groupId, me).pipe(Effect.orDie)
              yield* permissions.syncMemberRole(groupId, personId).pipe(Effect.orDie)
              const out = [
                ...(yield* permissions.syncMember(groupId, me)),
                ...(yield* permissions.syncMember(groupId, personId)),
              ]
              yield* groupEvents.purgeInbox(out)
              return out
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        const group = yield* groupEvents.publish(groupId)
        yield* groupEvents.afterSync(groupId, syncs)
        yield* groupEvents.memberChanged(groupId, me as unknown as MemberId)
        yield* groupEvents.memberChanged(groupId, personId as unknown as MemberId)
        return group
      })

      return RoleService.of({ list, create, update, remove, move, assign, transferOwnership })
    }),
  )
}
