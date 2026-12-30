// Roles, overwrites and bans of the in-memory fake: the same rules as the server's `GroupPermissions`, `RoleService`,
// `OverwriteService` and `BanService` (SPEC permissions §A), for the one person the fake signs in as (`db.meId`).
import {
  ALL_PERMISSION_BITS,
  bitOf,
  EVERYONE_DEFAULT,
  fromBits,
  MAX_ROLES,
  ROOM_PERMISSION_BITS,
  toBits,
  type GroupBan,
  type GroupMember,
  type Overwrite,
  type OverwriteScope,
  type OverwriteTarget,
  type Permission,
  type PermissionSet,
  type PrivateRoom,
  type Role,
  type Room,
} from "@nawah/contracts"
import { FakeError, type FakeDb } from "./db.ts"

const id = <T>(s: string) => s as T
const VIEW = bitOf("ViewRoom")
const ADMINISTRATOR = bitOf("Administrator")

interface StoredOverwrite {
  readonly scope: OverwriteScope
  readonly target: OverwriteTarget
  readonly allow: bigint
  readonly deny: bigint
}

export class FakeRoleBook {
  private readonly roles = new Map<string, Array<Role>>()
  private overwrites: Array<StoredOverwrite> = []
  private readonly bans = new Map<string, Array<GroupBan>>()
  private nextRole = 1

  constructor(private readonly db: FakeDb) {}

  /** The Group's roles, `@everyone` first; seeded like the server's migration: `@everyone` and `Admin`, which admins hold. */
  rolesOf(groupId: string): Array<Role> {
    let list = this.roles.get(groupId)
    if (!list) {
      const everyone: Role = {
        id: id(`ro_${groupId}_everyone`),
        groupId: id(groupId),
        name: "@everyone",
        color: null,
        position: 0,
        permissions: [...EVERYONE_DEFAULT],
        mentionable: false,
        hoist: false,
        everyone: true,
      }
      const admin: Role = {
        ...everyone,
        id: id(`ro_${groupId}_admin`),
        name: "Admin",
        position: 1,
        permissions: ["Administrator"],
        everyone: false,
      }
      list = [everyone, admin]
      this.roles.set(groupId, list)
      this.db.members.forEach((m, i) => {
        if (m.groupId === groupId && m.role === "admin" && !m.roleIds.includes(admin.id))
          this.db.members[i] = { ...m, roleIds: [...m.roleIds, admin.id] }
      })
    }
    return list
  }

  private memberOf(groupId: string, memberId: string): GroupMember | undefined {
    return this.db.members.find((m) => m.groupId === groupId && m.memberId === memberId)
  }

  private ownerOf(groupId: string) {
    return this.db.groups.get(groupId)?.ownerId as string | undefined
  }

  private heldRoles(groupId: string, memberId: string): Array<Role> {
    const member = this.memberOf(groupId, memberId)
    if (!member) return []
    return this.rolesOf(groupId).filter((r) => r.everyone || member.roleIds.includes(r.id))
  }

  /** What the member holds in the Group. */
  groupBits(groupId: string, memberId: string): bigint {
    if (!this.memberOf(groupId, memberId)) return 0n
    if (this.ownerOf(groupId) === memberId) return ALL_PERMISSION_BITS
    let bits = 0n
    for (const r of this.heldRoles(groupId, memberId)) bits |= toBits(r.permissions)
    return bits & ADMINISTRATOR ? ALL_PERMISSION_BITS : bits
  }

  private layer(bits: bigint, scope: OverwriteScope, groupId: string, memberId: string): bigint {
    const mine = this.overwrites.filter((o) => o.scope.kind === scope.kind && o.scope.id === scope.id)
    const apply = (b: bigint, o: { allow: bigint; deny: bigint }) =>
      (b & ~(o.deny & ROOM_PERMISSION_BITS)) | (o.allow & ROOM_PERMISSION_BITS)
    const roles = this.heldRoles(groupId, memberId)
    const everyone = roles.find((r) => r.everyone)!
    let out = bits
    const forEveryone = mine.find((o) => o.target.kind === "role" && o.target.id === everyone.id)
    if (forEveryone) out = apply(out, forEveryone)
    let allow = 0n
    let deny = 0n
    for (const o of mine)
      if (o.target.kind === "role" && o.target.id !== everyone.id && roles.some((r) => r.id === o.target.id)) {
        allow |= o.allow
        deny |= o.deny
      }
    out = apply(out, { allow, deny })
    const forMember = mine.find((o) => o.target.kind === "member" && o.target.id === memberId)
    return forMember ? apply(out, forMember) : out
  }

  /** What the member holds in the room: the Group's bits, then the Section's and the room's overwrites. */
  roomBits(room: Room, memberId: string): bigint {
    const groupId = room.groupId as string
    const base = this.groupBits(groupId, memberId)
    if (base === ALL_PERMISSION_BITS) return base
    let bits = base
    if (room.sectionId) bits = this.layer(bits, { kind: "section", id: room.sectionId }, groupId, memberId)
    bits = this.layer(bits, { kind: "room", id: room.id }, groupId, memberId)
    return bits & VIEW ? bits : bits & ~ROOM_PERMISSION_BITS
  }

  groupPermissions(groupId: string, memberId: string): PermissionSet {
    return fromBits(this.groupBits(groupId, memberId))
  }

  roomPermissions(room: Room, memberId: string): PermissionSet {
    return fromBits(this.roomBits(room, memberId))
  }

  top(groupId: string, memberId: string): number {
    if (this.ownerOf(groupId) === memberId) return Number.POSITIVE_INFINITY
    return this.heldRoles(groupId, memberId).reduce((t, r) => Math.max(t, r.position), 0)
  }

  /** `owner`, `admin` (Administrator, or ManageRoles with ManageRooms) or `member`. */
  private label(groupId: string, memberId: string): GroupMember["role"] {
    if (this.ownerOf(groupId) === memberId) return "owner"
    const bits = this.groupBits(groupId, memberId)
    const has = (f: Permission) => (bits & bitOf(f)) !== 0n
    return has("Administrator") || (has("ManageRoles") && has("ManageRooms")) ? "admin" : "member"
  }

  private setMember(groupId: string, memberId: string, patch: Partial<GroupMember>): GroupMember {
    const at = this.db.members.findIndex((m) => m.groupId === groupId && m.memberId === memberId)
    const next = { ...this.db.members[at]!, ...patch }
    this.db.members[at] = next
    return next
  }

  /** `participants` follow `ViewRoom`, for every member of every room of the Group; I hear about a room I lose. */
  sync(groupId: string) {
    const lost: Array<string> = []
    for (const room of this.db.rooms.values()) {
      if (room.groupId !== groupId) continue
      const parts = this.db.participants.get(room.conversationId)
      if (!parts) continue
      for (const m of this.db.members) {
        if (m.groupId !== groupId) continue
        const sees = (this.roomBits(room, m.memberId) & VIEW) !== 0n
        if (sees && !parts.has(m.memberId)) parts.set(m.memberId, 0)
        if (!sees && parts.has(m.memberId)) {
          parts.delete(m.memberId)
          if (m.memberId === this.db.meId) lost.push(room.conversationId)
        }
      }
    }
    for (const c of lost) {
      this.db.emit({ _tag: "HomeRowRemoved", conversationId: id(c), groupId: null })
      this.db.inbox.splice(0, this.db.inbox.length, ...this.db.inbox.filter((i) => i.conversationId !== c))
    }
    for (const m of this.db.members.filter((x) => x.groupId === groupId))
      this.setMember(groupId, m.memberId, { role: this.label(groupId, m.memberId) })
    this.db.emitGroup(groupId)
  }

  private need(groupId: string, flag: Permission) {
    this.db.groupInfo(groupId)
    if (!(this.groupBits(groupId, this.db.meId) & bitOf(flag)))
      throw new FakeError("Forbidden", `You need the ${flag} permission to do this`)
  }

  private roleById(roleId: string): Role {
    for (const list of this.roles.values()) {
      const r = list.find((x) => x.id === roleId)
      if (r) return r
    }
    for (const g of this.db.groups.keys()) {
      const r = this.rolesOf(g).find((x) => x.id === roleId)
      if (r) return r
    }
    throw new FakeError("NotFound", "role")
  }

  private replace(role: Role) {
    const list = this.rolesOf(role.groupId as string)
    list[list.findIndex((r) => r.id === role.id)] = role
  }

  list(groupId: string): Array<Role> {
    this.db.groupInfo(groupId)
    return [...this.rolesOf(groupId)].sort((a, b) => a.position - b.position)
  }

  create(
    groupId: string,
    fields: { name: string; color: string | null; permissions: PermissionSet; mentionable: boolean; hoist: boolean },
  ): Role {
    this.need(groupId, "ManageRoles")
    const held = this.groupBits(groupId, this.db.meId)
    if (toBits(fields.permissions) & ~held)
      throw new FakeError("Forbidden", "You can only give permissions you hold yourself")
    this.checkName(groupId, fields.name, null)
    const list = this.rolesOf(groupId)
    if (list.length >= MAX_ROLES) throw new FakeError("Invalid", `A Group has at most ${MAX_ROLES} roles`)
    list.forEach((r, i) => {
      if (r.position >= 1) list[i] = { ...r, position: r.position + 1 }
    })
    const role: Role = {
      id: id(`ro_${groupId}_${this.nextRole++}`),
      groupId: id(groupId),
      name: fields.name,
      color: fields.color,
      position: 1,
      permissions: fields.permissions,
      mentionable: fields.mentionable,
      hoist: fields.hoist,
      everyone: false,
    }
    list.push(role)
    this.db.emitGroup(groupId)
    return role
  }

  private checkName(groupId: string, name: string, except: string | null) {
    if (["everyone", "@everyone", "room", "@room"].includes(name.trim().toLowerCase()))
      throw new FakeError("Invalid", "This name is used by a Group mention")
    if (this.rolesOf(groupId).some((r) => r.id !== except && r.name.toLowerCase() === name.toLowerCase()))
      throw new FakeError("Conflict", "A role with this name exists")
  }

  update(
    roleId: string,
    patch: {
      name?: string
      color?: string | null
      permissions?: PermissionSet
      mentionable?: boolean
      hoist?: boolean
    },
  ): Role {
    const role = this.roleById(roleId)
    const groupId = role.groupId as string
    this.need(groupId, "ManageRoles")
    if (!role.everyone && !(role.position < this.top(groupId, this.db.meId)))
      throw new FakeError("Forbidden", "You can only edit roles below your highest role")
    if (role.everyone && patch.name !== undefined && patch.name !== role.name)
      throw new FakeError("Invalid", "@everyone can't be renamed")
    const held = this.groupBits(groupId, this.db.meId)
    const oldBits = toBits(role.permissions)
    const newBits = patch.permissions === undefined ? oldBits : toBits(patch.permissions)
    if (newBits & ~oldBits & ~held) throw new FakeError("Forbidden", "You can only give permissions you hold yourself")
    if (patch.name !== undefined && !role.everyone) this.checkName(groupId, patch.name, roleId)
    const next: Role = {
      ...role,
      name: role.everyone ? role.name : (patch.name ?? role.name),
      color: patch.color === undefined ? role.color : patch.color,
      permissions: patch.permissions === undefined ? role.permissions : fromBits(newBits),
      mentionable: role.everyone ? false : (patch.mentionable ?? role.mentionable),
      hoist: role.everyone ? false : (patch.hoist ?? role.hoist),
    }
    this.replace(next)
    this.sync(groupId)
    return next
  }

  remove(roleId: string) {
    const role = this.roleById(roleId)
    const groupId = role.groupId as string
    this.need(groupId, "ManageRoles")
    if (role.everyone) throw new FakeError("Invalid", "@everyone can't be deleted")
    if (!(role.position < this.top(groupId, this.db.meId)))
      throw new FakeError("Forbidden", "You can only delete roles below your highest role")
    const rest = this.rolesOf(groupId)
      .filter((r) => r.id !== roleId)
      .sort((a, b) => a.position - b.position)
      .map((r, i) => ({ ...r, position: i }))
    this.roles.set(groupId, rest)
    this.overwrites = this.overwrites.filter((o) => !(o.target.kind === "role" && o.target.id === roleId))
    this.db.members.forEach((m, i) => {
      if (m.groupId === groupId && m.roleIds.includes(role.id))
        this.db.members[i] = { ...m, roleIds: m.roleIds.filter((r) => r !== role.id) }
    })
    this.sync(groupId)
  }

  move(roleId: string, position: number): Array<Role> {
    const role = this.roleById(roleId)
    const groupId = role.groupId as string
    this.need(groupId, "ManageRoles")
    const top = this.top(groupId, this.db.meId)
    if (role.everyone) throw new FakeError("Invalid", "@everyone stays at the bottom")
    if (!(role.position < top)) throw new FakeError("Forbidden", "You can only move roles below your highest role")
    if (!(position < top))
      throw new FakeError("Forbidden", "You can only move a role to a place below your highest role")
    const ordered = this.rolesOf(groupId)
      .filter((r) => !r.everyone)
      .sort((a, b) => a.position - b.position)
    const without = ordered.filter((r) => r.id !== roleId)
    without.splice(Math.min(Math.max(position, 1), ordered.length) - 1, 0, role)
    this.roles.set(groupId, [
      this.rolesOf(groupId).find((r) => r.everyone)!,
      ...without.map((r, i) => ({ ...r, position: i + 1 })),
    ])
    this.db.emitGroup(groupId)
    return this.list(groupId)
  }

  assign(groupId: string, memberId: string, roleId: string, on: boolean): GroupMember {
    this.need(groupId, "ManageRoles")
    const role = this.roleById(roleId)
    if (role.groupId !== groupId) throw new FakeError("NotFound", "role")
    if (role.everyone) throw new FakeError("Invalid", "Everyone holds @everyone")
    if (!(role.position < this.top(groupId, this.db.meId)))
      throw new FakeError("Forbidden", "You can only give or take roles below your highest role")
    if (on && toBits(role.permissions) & ~this.groupBits(groupId, this.db.meId))
      throw new FakeError("Forbidden", "You can only give permissions you hold yourself")
    if (memberId.startsWith("b_") && !(this.groupBits(groupId, this.db.meId) & bitOf("ManageBots")))
      throw new FakeError("Forbidden", "You need the ManageBots permission to do this")
    const member = this.memberOf(groupId, memberId)
    if (!member) throw new FakeError("NotFound", "member")
    const moved = on !== member.roleIds.includes(role.id)
    const ids = on ? [...new Set([...member.roleIds, role.id])] : member.roleIds.filter((r) => r !== role.id)
    this.setMember(groupId, memberId, { roleIds: ids })
    this.sync(groupId)
    const changed = this.memberOf(groupId, memberId)!
    this.db.emit({ _tag: "MemberChanged", member: changed, removed: false })
    if (moved)
      this.db.groupNotice(groupId, {
        type: "role",
        actor: id(this.db.meId),
        member: id(memberId),
        role: role.name,
        on,
      })
    return changed
  }

  // ---- overwrites ---------------------------------------------------------------------------------------

  private scopeGroup(scope: OverwriteScope): string {
    const found = scope.kind === "room" ? this.db.rooms.get(scope.id) : this.db.sections.get(scope.id)
    if (!found) throw new FakeError("NotFound", scope.kind)
    return found.groupId as string
  }

  private read(scope: OverwriteScope): Array<Overwrite> {
    return this.overwrites
      .filter((o) => o.scope.kind === scope.kind && o.scope.id === scope.id)
      .map((o) => ({ scope, target: o.target, allow: fromBits(o.allow), deny: fromBits(o.deny) }))
  }

  overwritesGet(scope: OverwriteScope): Array<Overwrite> {
    this.need(this.scopeGroup(scope), "ManageRoles")
    return this.read(scope)
  }

  overwritesSet(
    scope: OverwriteScope,
    target: OverwriteTarget,
    allow: PermissionSet,
    deny: PermissionSet,
  ): Array<Overwrite> {
    const groupId = this.scopeGroup(scope)
    this.need(groupId, "ManageRoles")
    const a = toBits(allow)
    const d = toBits(deny)
    if ((a | d) & ~ROOM_PERMISSION_BITS)
      throw new FakeError("Invalid", "Only room permissions can be allowed or denied here")
    if (a & d) throw new FakeError("Invalid", "A permission can't be both allowed and denied")
    const room = scope.kind === "room" ? this.db.rooms.get(scope.id)! : null
    const mine = room ? this.roomBits(room, this.db.meId) : this.groupBits(groupId, this.db.meId)
    if (a & ~mine) throw new FakeError("Forbidden", "You can only allow permissions you hold yourself")
    if (target.kind === "role") {
      const role = this.rolesOf(groupId).find((r) => r.id === target.id)
      if (!role) throw new FakeError("NotFound", "role")
      if (!role.everyone && !(role.position < this.top(groupId, this.db.meId)))
        throw new FakeError("Forbidden", "You can only change roles below your highest role")
    } else {
      if (!this.memberOf(groupId, target.id)) throw new FakeError("NotFound", "member")
      if (!(this.top(groupId, this.db.meId) > this.top(groupId, target.id)))
        throw new FakeError("Forbidden", "You can only change members whose highest role is below yours")
    }
    this.overwrites = this.overwrites.filter(
      (o) =>
        !(
          o.scope.kind === scope.kind &&
          o.scope.id === scope.id &&
          o.target.kind === target.kind &&
          o.target.id === target.id
        ),
    )
    if (a !== 0n || d !== 0n) this.overwrites.push({ scope, target, allow: a, deny: d })
    this.sync(groupId)
    return this.read(scope)
  }

  /** A new Announcements room: `@everyone` denied SendMessages there, like the server's createRoom. */
  makeAnnouncements(room: Room) {
    const everyone = this.rolesOf(room.groupId as string).find((r) => r.everyone)!
    this.overwrites.push({
      scope: { kind: "room", id: room.id },
      target: { kind: "role", id: everyone.id },
      allow: 0n,
      deny: bitOf("SendMessages"),
    })
  }

  /** A new room only these see (and its maker), written as `@everyone` deny with allows. */
  makePrivate(room: Room, priv: PrivateRoom) {
    const groupId = room.groupId as string
    const everyone = this.rolesOf(groupId).find((r) => r.everyone)!
    const scope: OverwriteScope = { kind: "room", id: room.id }
    this.overwrites.push({ scope, target: { kind: "role", id: everyone.id }, allow: 0n, deny: VIEW })
    for (const roleId of priv.roleIds) {
      if (!this.rolesOf(groupId).some((r) => r.id === roleId && !r.everyone))
        throw new FakeError("Invalid", "A role is not in this Group")
      this.overwrites.push({ scope, target: { kind: "role", id: roleId }, allow: VIEW, deny: 0n })
    }
    for (const memberId of new Set([...priv.memberIds, this.db.meId])) {
      if (!this.memberOf(groupId, memberId)) throw new FakeError("Invalid", "A member is not in this Group")
      this.overwrites.push({ scope, target: { kind: "member", id: memberId }, allow: VIEW, deny: 0n })
    }
    this.sync(groupId)
  }

  /** A room or Section went away, or a room changed Section: its overwrites, and who sees what. */
  forget(scope: OverwriteScope) {
    this.overwrites = this.overwrites.filter((o) => !(o.scope.kind === scope.kind && o.scope.id === scope.id))
  }

  // ---- bans and ownership -------------------------------------------------------------------------------

  isBanned(groupId: string, memberId: string) {
    return (this.bans.get(groupId) ?? []).some((b) => b.memberId === memberId)
  }

  ban(groupId: string, memberId: string, reason: string | null) {
    this.need(groupId, "BanMembers")
    if (memberId === this.db.meId) throw new FakeError("Invalid", "You can't ban yourself")
    if (!this.memberOf(groupId, memberId)) throw new FakeError("NotFound", "member")
    if (this.ownerOf(groupId) === memberId) throw new FakeError("Invalid", "The owner can't be banned")
    if (!(this.top(groupId, this.db.meId) > this.top(groupId, memberId)))
      throw new FakeError("Forbidden", "You can only ban members whose highest role is below yours")
    this.bans.set(groupId, [
      { groupId: id(groupId), memberId: id(memberId), by: id(this.db.meId), reason, createdAt: this.db.now() },
      ...(this.bans.get(groupId) ?? []),
    ])
    this.db.removeMemberUnchecked(groupId, memberId)
    this.db.groupNotice(groupId, { type: "removed", member: id(memberId), banned: true, actor: id(this.db.meId) })
  }

  unban(groupId: string, memberId: string) {
    this.need(groupId, "BanMembers")
    const list = this.bans.get(groupId) ?? []
    if (!list.some((b) => b.memberId === memberId)) throw new FakeError("NotFound", "ban")
    this.bans.set(
      groupId,
      list.filter((b) => b.memberId !== memberId),
    )
  }

  banList(groupId: string, before: number | null, limit: number): Array<GroupBan> {
    this.need(groupId, "BanMembers")
    return (this.bans.get(groupId) ?? [])
      .filter((b) => before === null || b.createdAt < before)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, Math.min(limit, 100))
  }

  transferOwnership(groupId: string, personId: string) {
    this.db.groupInfo(groupId)
    const group = this.db.groups.get(groupId)!
    if (group.ownerId !== this.db.meId) throw new FakeError("Forbidden", "Only the owner can transfer ownership")
    if (personId === this.db.meId) throw new FakeError("Invalid", "You already own this Group")
    return this.handOver(groupId, personId)
  }

  /** The same, whoever asks. */
  handOver(groupId: string, personId: string) {
    const group = this.db.groups.get(groupId)!
    if (!personId.startsWith("p_") || !this.memberOf(groupId, personId)) throw new FakeError("NotFound", "member")
    const next = { ...group, ownerId: id<typeof group.ownerId>(personId) }
    this.db.groups.set(groupId, next)
    this.sync(groupId)
    for (const m of [group.ownerId, personId]) {
      const member = this.memberOf(groupId, m)
      if (member) this.db.emit({ _tag: "MemberChanged", member, removed: false })
    }
    return next
  }
}
