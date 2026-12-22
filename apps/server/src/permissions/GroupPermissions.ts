import {
  EVERYONE_DEFAULT_BITS,
  Forbidden,
  fromBits,
  NotFound,
  bitOf,
  type ConversationId,
  type GroupId,
  type GroupRole,
  type MemberId,
  type Permission,
  type PermissionSet,
  type PersonId,
  type RoomId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { asMember, asPerson, newId, nonEmpty, now } from "../util.ts"
import {
  groupBits,
  NO_OVERWRITES,
  roleLabel,
  roomBits,
  topOf,
  type Overwrite,
  type Overwrites,
  type RoleGrant,
} from "./resolve.ts"

/** Where a permission is asked: the Group itself, or one room (its Section's and its own overwrites count). */
export type PermissionScope =
  | { readonly kind: "group"; readonly groupId: GroupId }
  | { readonly kind: "room"; readonly roomId: RoomId }

export const inGroup = (groupId: GroupId): PermissionScope => ({ kind: "group", groupId })
export const inRoom = (roomId: RoomId): PermissionScope => ({ kind: "room", roomId })

/** `Forbidden` naming the flag unless `set` holds it. For a caller that resolved a set once (`forRoom`) and checks several flags. */
export const requireFlag = (set: PermissionSet, flag: Permission): Effect.Effect<void, Forbidden> =>
  set.includes(flag)
    ? Effect.void
    : Effect.fail(new Forbidden({ message: `You need the ${flag} permission to do this` }))

/** What `syncRoom` and `syncMember` changed in a room's `participants`. */
export interface RoomSync {
  readonly roomId: RoomId
  readonly groupId: GroupId
  readonly conversationId: ConversationId
  /** Now participants. */
  readonly added: ReadonlyArray<MemberId>
  /** No longer participants. */
  readonly removed: ReadonlyArray<MemberId>
}

export interface SyncOptions {
  /**
   * Where someone who gains the room starts reading: `at-current-seq` (the default: they don't get the history as
   * unread, SPEC §0 "Engine") or `from-start` (what a new member of a Group gets today: every message is unread).
   */
  readonly newcomers?: "at-current-seq" | "from-start"
}

interface Loaded {
  readonly ownerId: string
  readonly isMember: boolean
  /** The member's roles, `@everyone` included. Empty for a non-member. */
  readonly roles: ReadonlyArray<RoleGrant>
}

interface RoomRef {
  readonly id: string
  readonly sectionId: string | null
  readonly conversationId: string
  readonly lastSeq: number
}

const VIEW_ROOM = bitOf("ViewRoom")

export class GroupPermissions extends Context.Service<
  GroupPermissions,
  {
    /** What `memberId` may do in the Group. Empty for someone who isn't a member. NotFound if the Group doesn't exist or the workspace hides it. */
    forGroup(groupId: GroupId, memberId: string): Effect.Effect<PermissionSet, NotFound>
    /** What `memberId` may do in the room: the Group's bits with the Section's and the room's overwrites applied. */
    forRoom(roomId: RoomId, memberId: string): Effect.Effect<PermissionSet, NotFound>
    /** The Group's set and one for each of its rooms (every room, visible or not), in one pass. */
    overview(
      groupId: GroupId,
      memberId: string,
    ): Effect.Effect<{ group: PermissionSet; rooms: ReadonlyMap<RoomId, PermissionSet> }, NotFound>
    /**
     * Fails with `Forbidden` naming the missing flag (or "Not a member of this Group"), `NotFound` for a Group or room
     * that doesn't exist. Answers the set it checked, so a caller that needs more flags doesn't ask again.
     */
    require(
      scope: PermissionScope,
      memberId: string,
      flag: Permission,
    ): Effect.Effect<PermissionSet, NotFound | Forbidden>
    /** A member of the Group, with no flag needed. NotFound for a missing Group, Forbidden for a non-member. */
    requireMember(
      groupId: GroupId,
      memberId: string,
    ): Effect.Effect<{ ownerId: PersonId; isOwner: boolean; role: GroupRole }, NotFound | Forbidden>
    /** The highest position among the member's roles: 0 for `@everyone` only (and for a non-member), infinite for the owner. */
    topPosition(groupId: GroupId, memberId: string): Effect.Effect<number>
    /**
     * Hierarchy: `actor`'s top position must be strictly above `target`'s, else `Forbidden`. The rule behind removing
     * and banning members, and behind editing or assigning roles (SPEC §A "Roles").
     */
    requireAbove(groupId: GroupId, actor: string, target: string, message: string): Effect.Effect<void, Forbidden>
    /**
     * Makes the room's `participants` match who holds `ViewRoom` now. Runs in the caller's transaction when there is
     * one, so call it in the same transaction as the change that moved a bit. Tell people after the commit with `announce`.
     */
    syncRoom(roomId: RoomId, options?: SyncOptions): Effect.Effect<RoomSync, NotFound>
    /** `syncRoom` for every room of the Group, for one member: a join, a role assigned or taken away. Rooms that didn't change are left out. */
    syncMember(groupId: GroupId, memberId: string, options?: SyncOptions): Effect.Effect<ReadonlyArray<RoomSync>>
    /** After the commit: each person who gained or lost a room gets their Group's home row again (its unread counts moved). */
    announce(syncs: ReadonlyArray<RoomSync>): Effect.Effect<void>
    /** `@everyone` (position 0) and `Admin` (position 1) of a new Group. Part of the transaction that makes the Group. */
    seedRoles(groupId: GroupId): Effect.Effect<void>
    /** Writes `group_members.role` from the member's roles (`owner`, `admin` or `member`) and answers it. */
    syncMemberRole(groupId: GroupId, memberId: string): Effect.Effect<GroupRole, NotFound>
  }
>()("@nawah/server/permissions/GroupPermissions") {
  static readonly layer = Layer.effect(
    GroupPermissions,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const conversations = yield* ConversationService
      const events = yield* LiveEvents

      const toGrant = (r: { roleId: string; position: number; permissions: string; everyone: boolean }): RoleGrant => ({
        id: r.roleId,
        position: r.position,
        permissions: BigInt(r.permissions),
        everyone: r.everyone,
      })

      /**
       * One query: the Group's owner, whether `memberId` is in it, and the roles they hold (`@everyone` among them).
       * NotFound for a Group the workspace hides, unless `hiddenToo`: keeping rooms and labels in step asks for any
       * Group, also one that is being made and isn't the workspace's yet.
       */
      const loadMember = Effect.fnUntraced(function* (groupId: string, memberId: string, hiddenToo = false) {
        const rows = yield* sql<{
          ownerId: string
          isMember: boolean
          roleId: string | null
          position: number | null
          permissions: string | null
          everyone: boolean | null
        }>`
          SELECT g.owner_id, (gm.member_id IS NOT NULL) AS is_member,
                 r.id AS role_id, r.position, r.permissions::text AS permissions, r.everyone
          FROM groups g
          LEFT JOIN group_members gm ON gm.group_id = g.id AND gm.member_id = ${memberId}
          LEFT JOIN group_roles r ON r.group_id = g.id AND gm.member_id IS NOT NULL AND (r.everyone OR EXISTS (
            SELECT 1 FROM group_member_roles mr WHERE mr.group_id = g.id AND mr.member_id = gm.member_id AND mr.role_id = r.id))
          WHERE g.id = ${groupId} AND ${hiddenToo ? sql`TRUE` : workspace.groupShown(sql`g.id`)}`.pipe(Effect.orDie)
        if (rows.length === 0) return yield* new NotFound({ what: "group", id: groupId })
        const roles = rows.flatMap((r) =>
          r.roleId === null
            ? []
            : [
                toGrant({
                  ...r,
                  roleId: r.roleId,
                  position: r.position!,
                  permissions: r.permissions!,
                  everyone: r.everyone!,
                }),
              ],
        )
        return { ownerId: rows[0]!.ownerId, isMember: rows[0]!.isMember, roles } satisfies Loaded
      })

      /** The Section's and the room's overwrites, for each room asked, from one query over the Group's `group_overwrites`. */
      const overwritesFor = Effect.fnUntraced(function* (
        groupId: string,
        rooms: ReadonlyArray<{ id: string; sectionId: string | null }>,
      ) {
        const rows = yield* sql<{
          scopeKind: string
          scopeId: string
          targetKind: string
          targetId: string
          allow: string
          deny: string
        }>`
          SELECT scope_kind, scope_id, target_kind, target_id, allow::text AS allow, deny::text AS deny
          FROM group_overwrites WHERE group_id = ${groupId}`.pipe(Effect.orDie)
        const byScope = new Map<string, Array<Overwrite>>()
        for (const r of rows) {
          const key = `${r.scopeKind}:${r.scopeId}`
          const list = byScope.get(key) ?? []
          list.push({
            targetKind: r.targetKind as "role" | "member",
            targetId: r.targetId,
            allow: BigInt(r.allow),
            deny: BigInt(r.deny),
          })
          byScope.set(key, list)
        }
        return new Map<string, Overwrites>(
          rooms.map((r) => [
            r.id,
            rows.length === 0
              ? NO_OVERWRITES
              : {
                  section: r.sectionId === null ? [] : (byScope.get(`section:${r.sectionId}`) ?? []),
                  room: byScope.get(`room:${r.id}`) ?? [],
                },
          ]),
        )
      })

      const groupBitsOf = (loaded: Loaded, memberId: string) =>
        loaded.isMember ? groupBits({ isOwner: loaded.ownerId === memberId, roles: loaded.roles }) : 0n

      const roomBitsOf = (loaded: Loaded, memberId: string, overwrites: Overwrites) => {
        if (!loaded.isMember) return 0n
        const isOwner = loaded.ownerId === memberId
        return roomBits({
          isOwner,
          base: groupBits({ isOwner, roles: loaded.roles }),
          memberId,
          everyoneId: loaded.roles.find((r) => r.everyone)?.id ?? "",
          roleIds: new Set(loaded.roles.map((r) => r.id)),
          overwrites,
        })
      }

      const roomRow = Effect.fnUntraced(function* (roomId: string) {
        const [room] = yield* sql<{ groupId: string; sectionId: string | null }>`
          SELECT group_id, section_id FROM rooms WHERE id = ${roomId}`.pipe(Effect.orDie)
        if (!room) return yield* new NotFound({ what: "room", id: roomId })
        return room
      })

      /** The member and the bits they hold at `scope`. */
      const resolve = Effect.fnUntraced(function* (scope: PermissionScope, memberId: string) {
        if (scope.kind === "group") {
          const loaded = yield* loadMember(scope.groupId, memberId)
          return { groupId: scope.groupId as string, loaded, bits: groupBitsOf(loaded, memberId) }
        }
        const room = yield* roomRow(scope.roomId)
        const loaded = yield* loadMember(room.groupId, memberId)
        const overwrites = (yield* overwritesFor(room.groupId, [{ id: scope.roomId, sectionId: room.sectionId }])).get(
          scope.roomId,
        )!
        return { groupId: room.groupId, loaded, bits: roomBitsOf(loaded, memberId, overwrites) }
      })

      const forGroup = Effect.fn("GroupPermissions.forGroup")(function* (groupId: GroupId, memberId: string) {
        return fromBits((yield* resolve(inGroup(groupId), memberId)).bits)
      })

      const forRoom = Effect.fn("GroupPermissions.forRoom")(function* (roomId: RoomId, memberId: string) {
        return fromBits((yield* resolve(inRoom(roomId), memberId)).bits)
      })

      const overview = Effect.fn("GroupPermissions.overview")(function* (groupId: GroupId, memberId: string) {
        const loaded = yield* loadMember(groupId, memberId)
        const rooms = yield* sql<{ id: string; sectionId: string | null }>`
          SELECT id, section_id FROM rooms WHERE group_id = ${groupId}`.pipe(Effect.orDie)
        const overwrites = yield* overwritesFor(groupId, rooms)
        return {
          group: fromBits(groupBitsOf(loaded, memberId)),
          rooms: new Map(
            rooms.map((r) => [r.id as RoomId, fromBits(roomBitsOf(loaded, memberId, overwrites.get(r.id)!))]),
          ),
        }
      })

      const require_ = Effect.fn("GroupPermissions.require")(function* (
        scope: PermissionScope,
        memberId: string,
        flag: Permission,
      ) {
        const { loaded, bits } = yield* resolve(scope, memberId)
        if (!loaded.isMember) return yield* new Forbidden({ message: "Not a member of this Group" })
        const set = fromBits(bits)
        yield* requireFlag(set, flag)
        return set
      })

      const requireMember = Effect.fn("GroupPermissions.requireMember")(function* (groupId: GroupId, memberId: string) {
        const loaded = yield* loadMember(groupId, memberId)
        if (!loaded.isMember) return yield* new Forbidden({ message: "Not a member of this Group" })
        const isOwner = loaded.ownerId === memberId
        return {
          ownerId: loaded.ownerId as PersonId,
          isOwner,
          role: roleLabel(isOwner, groupBitsOf(loaded, memberId)),
        }
      })

      const topPosition = Effect.fn("GroupPermissions.topPosition")(function* (groupId: GroupId, memberId: string) {
        const loaded = yield* loadMember(groupId, memberId).pipe(
          Effect.catchTag("NotFound", () => Effect.succeed(null)),
        )
        return loaded?.isMember ? topOf(loaded.ownerId === memberId, loaded.roles) : 0
      })

      const requireAbove = Effect.fn("GroupPermissions.requireAbove")(function* (
        groupId: GroupId,
        actor: string,
        target: string,
        message: string,
      ) {
        const [mine, theirs] = yield* Effect.all([topPosition(groupId, actor), topPosition(groupId, target)])
        if (!(mine > theirs)) return yield* new Forbidden({ message })
      })

      // ---- keeping `participants` in step ----------------------------------------------------------------

      /** Gives and takes away the room for the given members, to match `wanted`. */
      const applyRoom = Effect.fnUntraced(function* (
        groupId: string,
        room: RoomRef,
        current: ReadonlySet<string>,
        wanted: ReadonlySet<string>,
        options: SyncOptions | undefined,
      ) {
        const added = [...wanted].filter((m) => !current.has(m))
        const removed = [...current].filter((m) => !wanted.has(m))
        const readSeq = options?.newcomers === "from-start" ? 0 : room.lastSeq
        if (added.length > 0)
          yield* sql`INSERT INTO participants ${sql.insert(
            nonEmpty(
              added.map((m) => ({ conversation_id: room.conversationId, member_id: m, last_read_seq: readSeq })),
            ),
          )} ON CONFLICT DO NOTHING`.pipe(Effect.orDie)
        if (removed.length > 0)
          yield* sql`DELETE FROM participants WHERE conversation_id = ${room.conversationId} AND ${sql.in("member_id", removed)}`.pipe(
            Effect.orDie,
          )
        return {
          roomId: room.id as RoomId,
          groupId: groupId as GroupId,
          conversationId: room.conversationId as ConversationId,
          added: added.map(asMember),
          removed: removed.map(asMember),
        } satisfies RoomSync
      })

      const syncRoom = Effect.fn("GroupPermissions.syncRoom")(function* (roomId: RoomId, options?: SyncOptions) {
        const [room] = yield* sql<RoomRef & { groupId: string }>`
          SELECT r.id, r.group_id, r.section_id, r.conversation_id, c.last_seq
          FROM rooms r JOIN conversations c ON c.id = r.conversation_id WHERE r.id = ${roomId}`.pipe(Effect.orDie)
        if (!room) return yield* new NotFound({ what: "room", id: roomId })
        // The same Group-level lock joins, role changes and overwrite changes take, before anything is read.
        yield* sql`SELECT 1 FROM groups WHERE id = ${room.groupId} FOR UPDATE`.pipe(Effect.orDie)
        const [owner] = yield* sql<{ ownerId: string }>`SELECT owner_id FROM groups WHERE id = ${room.groupId}`.pipe(
          Effect.orDie,
        )
        const roleRows = yield* sql<{ roleId: string; position: number; permissions: string; everyone: boolean }>`
          SELECT id AS role_id, position, permissions::text AS permissions, everyone FROM group_roles WHERE group_id = ${room.groupId}`.pipe(
          Effect.orDie,
        )
        const grants = new Map(roleRows.map((r) => [r.roleId, toGrant(r)]))
        const everyone = roleRows.find((r) => r.everyone)
        const members = yield* sql<{ memberId: string; roleIds: ReadonlyArray<string> }>`
          SELECT gm.member_id,
                 COALESCE(array_agg(mr.role_id) FILTER (WHERE mr.role_id IS NOT NULL), '{}') AS role_ids
          FROM group_members gm
          LEFT JOIN group_member_roles mr ON mr.group_id = gm.group_id AND mr.member_id = gm.member_id
          WHERE gm.group_id = ${room.groupId} GROUP BY gm.member_id`.pipe(Effect.orDie)
        const overwrites = (yield* overwritesFor(room.groupId, [room])).get(room.id)!
        const wanted = new Set<string>()
        for (const m of members) {
          const roles = [
            ...(everyone ? [toGrant(everyone)] : []),
            ...m.roleIds.flatMap((id) => (grants.has(id) && id !== everyone?.roleId ? [grants.get(id)!] : [])),
          ]
          const loaded: Loaded = { ownerId: owner!.ownerId, isMember: true, roles }
          if (roomBitsOf(loaded, m.memberId, overwrites) & VIEW_ROOM) wanted.add(m.memberId)
        }
        const current = new Set(
          (yield* sql<{ memberId: string }>`
            SELECT member_id FROM participants WHERE conversation_id = ${room.conversationId}`.pipe(Effect.orDie)).map(
            (r) => r.memberId,
          ),
        )
        return yield* applyRoom(room.groupId, room, current, wanted, options)
      })

      const syncMember = Effect.fn("GroupPermissions.syncMember")(function* (
        groupId: GroupId,
        memberId: string,
        options?: SyncOptions,
      ) {
        const loaded = yield* loadMember(groupId, memberId, true).pipe(Effect.orDie)
        const rooms = yield* sql<RoomRef>`
          SELECT r.id, r.section_id, r.conversation_id, c.last_seq
          FROM rooms r JOIN conversations c ON c.id = r.conversation_id WHERE r.group_id = ${groupId}`.pipe(
          Effect.orDie,
        )
        if (rooms.length === 0) return []
        const overwrites = yield* overwritesFor(groupId, rooms)
        const inside = new Set(
          (yield* sql<{ conversationId: string }>`
            SELECT conversation_id FROM participants
            WHERE member_id = ${memberId} AND ${sql.in(
              "conversation_id",
              rooms.map((r) => r.conversationId),
            )}`.pipe(Effect.orDie)).map((r) => r.conversationId),
        )
        const changed: Array<RoomSync> = []
        for (const room of rooms) {
          const sees = (roomBitsOf(loaded, memberId, overwrites.get(room.id)!) & VIEW_ROOM) !== 0n
          const sync = yield* applyRoom(
            groupId,
            room,
            new Set(inside.has(room.conversationId) ? [memberId] : []),
            new Set(sees ? [memberId] : []),
            options,
          )
          if (sync.added.length + sync.removed.length > 0) changed.push(sync)
        }
        return changed
      })

      const announce = Effect.fn("GroupPermissions.announce")(function* (syncs: ReadonlyArray<RoomSync>) {
        // One query for each person, however many Groups moved for them.
        const byPerson = new Map<string, Set<GroupId>>()
        for (const s of syncs)
          for (const m of [...s.added, ...s.removed])
            if (m.startsWith("p_")) byPerson.set(m, (byPerson.get(m) ?? new Set()).add(s.groupId))
        yield* Effect.forEach(
          byPerson,
          ([person, groupIds]) =>
            conversations.groupRows(asPerson(person), [...groupIds]).pipe(
              Effect.flatMap((rows) =>
                Effect.forEach(rows, (row) => events.publish([asPerson(person)], { _tag: "HomeRowUpserted", row }), {
                  discard: true,
                }),
              ),
            ),
          { discard: true },
        )
      })

      const seedRoles = Effect.fn("GroupPermissions.seedRoles")(function* (groupId: GroupId) {
        const t = yield* now
        yield* sql`
          INSERT INTO group_roles (id, group_id, name, position, permissions, everyone, created_at) VALUES
            (${newId("ro")}, ${groupId}, '@everyone', 0, ${EVERYONE_DEFAULT_BITS.toString()}::bigint, true, ${t}),
            (${newId("ro")}, ${groupId}, 'Admin', 1, ${bitOf("Administrator").toString()}::bigint, false, ${t})`.pipe(
          Effect.orDie,
        )
      })

      const syncMemberRole = Effect.fn("GroupPermissions.syncMemberRole")(function* (
        groupId: GroupId,
        memberId: string,
      ) {
        const loaded = yield* loadMember(groupId, memberId, true)
        const role = roleLabel(loaded.ownerId === memberId, groupBitsOf(loaded, memberId))
        yield* sql`UPDATE group_members SET role = ${role} WHERE group_id = ${groupId} AND member_id = ${memberId}`.pipe(
          Effect.orDie,
        )
        return role
      })

      return GroupPermissions.of({
        forGroup,
        forRoom,
        overview,
        require: require_,
        requireMember,
        topPosition,
        requireAbove,
        syncRoom,
        syncMember,
        announce,
        seedRoles,
        syncMemberRole,
      })
    }),
  )
}
