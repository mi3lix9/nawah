// Roles, overwrites and bans for views on any platform: the store slices and the pure steps that fill them. The
// server decides what is allowed; these only keep what it answered, and say where I stand in the hierarchy so a
// control can be hidden before the call (`can` and the `my…Permissions` selectors do the rest).
import type { GroupBan, GroupMember, Overwrite, OverwriteScope, Permission, Role } from "@nawah/contracts"
import { findGroupMentionTokens } from "@nawah/contracts"
import { can, myRoomPermissions } from "./permissions.ts"
import type { GroupView, Store } from "./store.ts"

/** The key of a scope in `store.overwrites`. */
export const overwriteKey = (scope: OverwriteScope): string => `${scope.kind}:${scope.id}`

/** The Group's roles, `@everyone` first, then by position (empty until `roles.list` answered). */
export const rolesOf = (store: Store, groupId: string): ReadonlyArray<Role> => store.roles[groupId] ?? []

/** The roles a member holds, `@everyone` left out, highest first. */
export const rolesOfMember = (
  store: Store,
  groupId: string,
  member: Pick<GroupMember, "roleIds">,
): ReadonlyArray<Role> =>
  rolesOf(store, groupId)
    .filter((r) => !r.everyone && member.roleIds.includes(r.id))
    .sort((a, b) => b.position - a.position)

/**
 * My highest role's position: 0 with `@everyone` only, infinite for the owner. A control to edit a role is shown only
 * for roles below this (the server refuses the rest).
 */
export const myTopPosition = (store: Store, groupId: string): number => {
  const view = store.groups[groupId]
  if (!view) return 0
  if ((view.group.ownerId as string) === view.me.memberId) return Number.POSITIVE_INFINITY
  return rolesOfMember(store, groupId, view.me)[0]?.position ?? 0
}

/** I may edit, delete, move and give this role (not `@everyone`'s name or place; its flags are editable by anyone managing roles). */
export const canEditRole = (store: Store, groupId: string, role: Role): boolean =>
  role.everyone || role.position < myTopPosition(store, groupId)

export const setRoles = (store: Store, groupId: string, roles: ReadonlyArray<Role>): Store => ({
  ...store,
  roles: { ...store.roles, [groupId]: [...roles].sort((a, b) => a.position - b.position) },
})

/** A role made or changed, from an answer of `roles.create` or `roles.update`. */
export const upsertRole = (store: Store, role: Role): Store =>
  setRoles(store, role.groupId, [...rolesOf(store, role.groupId).filter((r) => r.id !== role.id), role])

export const removeRole = (store: Store, groupId: string, roleId: string): Store => ({
  ...setRoles(
    store,
    groupId,
    rolesOf(store, groupId).filter((r) => r.id !== roleId),
  ),
  groups: Object.fromEntries(
    Object.entries(store.groups).map(([k, v]): [string, GroupView] => [
      k,
      k === groupId
        ? { ...v, members: v.members.map((m) => ({ ...m, roleIds: m.roleIds.filter((r) => r !== roleId) })) }
        : v,
    ]),
  ),
})

/** A member after `roles.assign` or `roles.unassign`. */
export const setMember = (store: Store, member: GroupMember): Store => {
  const view = store.groups[member.groupId]
  if (!view) return store
  return {
    ...store,
    groups: {
      ...store.groups,
      [member.groupId]: {
        ...view,
        members: view.members.map((m) => (m.memberId === member.memberId ? member : m)),
        me: view.me.memberId === member.memberId ? member : view.me,
      },
    },
  }
}

export const setOverwrites = (store: Store, scope: OverwriteScope, list: ReadonlyArray<Overwrite>): Store => ({
  ...store,
  overwrites: { ...store.overwrites, [overwriteKey(scope)]: list },
})

export const overwritesOf = (store: Store, scope: OverwriteScope): ReadonlyArray<Overwrite> =>
  store.overwrites[overwriteKey(scope)] ?? []

/** A page of `groups.bans`: the first page replaces what's held, a later one (`more`) is added to it. */
export const setBans = (store: Store, groupId: string, page: ReadonlyArray<GroupBan>, more = false): Store => ({
  ...store,
  bans: { ...store.bans, [groupId]: more ? [...(store.bans[groupId] ?? []), ...page] : page },
})

export const removeBan = (store: Store, groupId: string, memberId: string): Store => ({
  ...store,
  bans: { ...store.bans, [groupId]: (store.bans[groupId] ?? []).filter((b) => b.memberId !== memberId) },
})

/**
 * An answer of `groups.get` into the store: the Group's rooms (only the ones I can see), members and what I may do.
 * Apps call this on every `GroupChanged` of an open Group, since a role or overwrite change moves `myPermissions`
 * without any other field of the event changing.
 */
export const applyGroupGet = (store: Store, view: GroupView): Store => ({
  ...store,
  groups: { ...store.groups, [view.group.id]: view },
})

// ---- for the settings screens (Roles, Members, Permissions) and the composer, on every app ------------------

/** A role page's flags, grouped as the settings show them. Every flag is in exactly one group. */
export const ROLE_FLAG_GROUPS: ReadonlyArray<{
  readonly key: "general" | "rooms" | "bots"
  readonly flags: ReadonlyArray<Permission>
}> = [
  {
    key: "general",
    flags: [
      "Administrator",
      "ManageGroup",
      "ManageRoles",
      "ManageRooms",
      "CreateInvites",
      "RemoveMembers",
      "BanMembers",
      "ManageStickers",
    ],
  },
  {
    key: "rooms",
    flags: [
      "ViewRoom",
      "SendMessages",
      "SendInThreads",
      "CreateThreads",
      "ManageThreads",
      "ManageMessages",
      "PinMessages",
      "AttachMedia",
      "CreatePolls",
      "React",
      "MentionEveryone",
    ],
  },
  { key: "bots", flags: ["UseBots", "AddBots", "ManageBots"] },
]

/** The colors a role may take: theme accent keys (the presets' accents, dark enough for white text). */
export const ROLE_COLORS = {
  blue: "#2a77c5",
  violet: "#7768c9",
  green: "#3f843e",
  cyan: "#00819a",
  orange: "#b15f26",
  rose: "#c44c75",
  slate: "#707579",
} as const
export type RoleColorKey = keyof typeof ROLE_COLORS
export const ROLE_COLOR_KEYS = Object.keys(ROLE_COLORS) as ReadonlyArray<RoleColorKey>

/** A role's color as a hex, or null for the default (a key this client doesn't know reads as the default). */
export const roleHex = (color: string | null): string | null =>
  color !== null && color in ROLE_COLORS ? ROLE_COLORS[color as RoleColorKey] : null

/** A member's top position: the owner infinite, else their highest role's (0 with `@everyone` only). */
export const topPositionOf = (store: Store, groupId: string, memberId: string): number => {
  const view = store.groups[groupId]
  if (!view) return 0
  if ((view.group.ownerId as string) === memberId) return Number.POSITIVE_INFINITY
  const member = view.members.find((m) => m.memberId === memberId)
  return member ? (rolesOfMember(store, groupId, member)[0]?.position ?? 0) : 0
}

/**
 * I may remove (`RemoveMembers`) or ban (`BanMembers`) this member: I hold the flag, it isn't me or the owner, and
 * their top role is strictly below mine. Before `roles.list` answers, roles count as 0, so an owner still may.
 */
export const canActOn = (
  store: Store,
  groupId: string,
  memberId: string,
  flag: "RemoveMembers" | "BanMembers",
): boolean => {
  const view = store.groups[groupId]
  if (!view || memberId === view.me.memberId || memberId === (view.group.ownerId as string)) return false
  if (!can(view.myPermissions, flag)) return false
  return topPositionOf(store, groupId, memberId) < myTopPosition(store, groupId)
}

/** Roles I may give or take: not `@everyone`, below my top role, and holding only flags I hold. */
export const assignableRoles = (store: Store, groupId: string): ReadonlyArray<Role> => {
  const view = store.groups[groupId]
  if (!view || !can(view.myPermissions, "ManageRoles")) return []
  const top = myTopPosition(store, groupId)
  return rolesOf(store, groupId).filter(
    (r) => !r.everyone && r.position < top && r.permissions.every((p) => view.myPermissions.includes(p)),
  )
}

/** A flag's state in one overwrite row: in its allow, in its deny, or in neither (inherited). */
export type OverwriteState = "allow" | "inherit" | "deny"

export const overwriteState = (row: Pick<Overwrite, "allow" | "deny"> | undefined, flag: Permission): OverwriteState =>
  row?.allow.includes(flag) ? "allow" : row?.deny.includes(flag) ? "deny" : "inherit"

/** The row's allow and deny after one flag is set to `state` (what `overwrites.set` takes). */
export const withOverwriteState = (
  row: Pick<Overwrite, "allow" | "deny"> | undefined,
  flag: Permission,
  state: OverwriteState,
): { allow: ReadonlyArray<string>; deny: ReadonlyArray<string> } => {
  const allow = (row?.allow ?? []).filter((f) => f !== flag)
  const deny = (row?.deny ?? []).filter((f) => f !== flag)
  return {
    allow: state === "allow" ? [...allow, flag] : allow,
    deny: state === "deny" ? [...deny, flag] : deny,
  }
}

/**
 * The member list's blocks: each member under their highest role that is shown separately (`hoist`), the rest in
 * `rest`. Blocks follow the roles, highest first; empty blocks are left out.
 */
export const hoistedBlocks = <M extends { readonly roleIds: ReadonlyArray<string> }>(
  roles: ReadonlyArray<Role>,
  members: ReadonlyArray<M>,
): { blocks: ReadonlyArray<{ role: Role; members: ReadonlyArray<M> }>; rest: ReadonlyArray<M> } => {
  const hoisted = roles.filter((r) => r.hoist && !r.everyone).sort((a, b) => b.position - a.position)
  const by = new Map<string, Array<M>>(hoisted.map((r) => [r.id as string, []]))
  const rest: Array<M> = []
  for (const m of members) {
    const top = hoisted.find((r) => m.roleIds.includes(r.id))
    if (top) by.get(top.id)!.push(m)
    else rest.push(m)
  }
  return {
    blocks: hoisted.map((role) => ({ role, members: by.get(role.id)! })).filter((b) => b.members.length > 0),
    rest,
  }
}

/** What the @mention picker may offer besides people and Bots. */
export interface GroupMentionCandidate {
  readonly kind: "everyone" | "room" | "role"
  /** What's written after "@". */
  readonly name: string
  readonly role: Role | null
}

/**
 * `@everyone` and `@room` with `MentionEveryone` in the room; a role when it's mentionable or I hold
 * `MentionEveryone`. `query` is what's typed after "@" (matched from the start, case-insensitive).
 */
export const groupMentionCandidates = (
  store: Store,
  groupId: string,
  roomId: string,
  query: string,
): ReadonlyArray<GroupMentionCandidate> => {
  const q = query.toLowerCase()
  const all = can(myRoomPermissions(store, roomId), "MentionEveryone")
  const out: Array<GroupMentionCandidate> = []
  if (all) out.push({ kind: "everyone", name: "everyone", role: null }, { kind: "room", name: "room", role: null })
  for (const role of [...rolesOf(store, groupId)].sort((a, b) => b.position - a.position))
    if (!role.everyone && (all || role.mentionable)) out.push({ kind: "role", name: role.name, role })
  return out.filter((c) => c.name.toLowerCase().startsWith(q))
}

/**
 * A member's name from what the store already holds (any loaded conversation's members), for rows about someone who
 * may no longer be in the Group, like a ban. Null when nothing loaded names them.
 */
export const knownName = (store: Store, memberId: string): string | null => {
  for (const c of Object.values(store.conversations)) {
    const p = c.members.people.find((x) => x.person.id === memberId)
    if (p) return p.person.displayName
    const b = c.members.bots.find((x) => x.bot.id === memberId)
    if (b) return b.bot.displayName
  }
  return null
}

/**
 * The Group mentions in a body (`@everyone`, `@room`, a role), lowercased as `parseMarkdown(body, groupMentionNames(…))`
 * gives their handles, so the renderer highlights them like a person's mention, spaces and all.
 */
export const groupMentionHandles = (body: string, roles: ReadonlyArray<Pick<Role, "name">>): ReadonlySet<string> =>
  new Set(
    findGroupMentionTokens(
      body,
      roles.map((r) => r.name),
    ).map((tok) => (tok.roleName ?? tok.kind).toLowerCase()),
  )

/** The names `parseMarkdown` should read as one mention each: `everyone`, `room` and the Group's role names. */
export const groupMentionNames = (roles: ReadonlyArray<Pick<Role, "name" | "everyone">>): ReadonlyArray<string> => [
  "everyone",
  "room",
  ...roles.filter((r) => !r.everyone).map((r) => r.name),
]
