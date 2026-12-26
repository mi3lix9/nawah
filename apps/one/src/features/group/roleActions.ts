// What the Roles and Members screens do: each change shows at once, and the server's answer settles it.
import { removeRole, type Store, setMember, setRoles, upsertRole } from "@nawah/client"
import type { GroupMember, Permission, Role } from "@nawah/contracts"
import { useSession } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"

export type RolePatch = {
  readonly name?: string
  readonly color?: string | null
  readonly permissions?: ReadonlyArray<Permission>
  readonly mentionable?: boolean
  readonly hoist?: boolean
}

export const useRoleActions = (groupId: string) => {
  const session = useSession()
  const toast = useToast()
  const fail = (e: Error) => {
    toast(e.message)
    return null
  }
  const member = (s: Store, memberId: string) => s.groups[groupId]?.members.find((m) => m.memberId === memberId)
  const update = (role: Role, patch: RolePatch): Promise<boolean> => {
    session.update((s) => upsertRole(s, { ...role, ...patch } as Role))
    return session.call("roles.update", { roleId: role.id, ...patch } as never).then(
      (r) => {
        session.update((s) => upsertRole(s, r))
        return true
      },
      (e: Error) => {
        session.update((s) => upsertRole(s, role))
        fail(e)
        return false
      },
    )
  }
  return {
    update,
    /** `position` is another role's: this one takes its place. */
    move: (role: Role, position: number) =>
      session
        .call("roles.move", { roleId: role.id, position })
        .then((roles) => session.update((s) => setRoles(s, groupId, roles)), fail),
    create: (name: string, permissions: ReadonlyArray<Permission>) =>
      session
        .call("roles.create", {
          groupId: groupId as never,
          name,
          color: null,
          permissions,
          mentionable: false,
          hoist: false,
        })
        .then((r): Role | null => {
          session.update((s) => upsertRole(s, r))
          return r
        }, fail),
    remove: (role: Role) =>
      session
        .call("roles.delete", { roleId: role.id })
        .then(() => session.update((s) => removeRole(s, groupId, role.id)), fail),
    give: (memberId: string, role: Role, on: boolean) => {
      const before = member(session.getState().store, memberId)
      if (before)
        session.update((s) =>
          setMember(s, {
            ...before,
            roleIds: on ? [...before.roleIds, role.id] : before.roleIds.filter((x) => x !== role.id),
          } as GroupMember),
        )
      return session
        .call(on ? "roles.assign" : "roles.unassign", {
          groupId: groupId as never,
          memberId: memberId as never,
          roleId: role.id,
        })
        .then(
          (m) => session.update((s) => setMember(s, m)),
          (e: Error) => {
            if (before) session.update((s) => setMember(s, before))
            fail(e)
          },
        )
    },
  }
}
export type RoleActions = ReturnType<typeof useRoleActions>
