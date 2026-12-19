// Roles, overwrites and bans for views on any platform: the store slices and the pure steps that fill them. The
// server decides what is allowed; these only keep what it answered, and say where I stand in the hierarchy so a
// control can be hidden before the call (`can` and the `my…Permissions` selectors do the rest).
import type { GroupBan, GroupMember, Overwrite, OverwriteScope, Role } from "@nawah/contracts"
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
  if (view.group.ownerId === store.me?.person.id) return Number.POSITIVE_INFINITY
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
