// What the Roles and Members screens do: each change shows at once, and the server's answer settles it.
import { memberOf, removeRole, rolesOf, setMember, setRoles, upsertRole } from "@nawah/client"
import type { GroupMember, Permission, Role } from "@nawah/contracts"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { useToast } from "../../ui/index.ts"
import { editsBy } from "./edits.ts"

const FIELDS = ["name", "color", "permissions", "mentionable", "hoist"] as const

/** A role's permissions go whole: each change is made on the role as the one before it left it. */
const edits = editsBy<Session, Role>((session, key) => {
  const [groupId = "", roleId] = key.split(" ")
  const find = (roles: ReadonlyArray<Role>) => roles.find((r) => r.id === roleId)!
  return {
    get: () => find(rolesOf(session.getState().store, groupId)),
    show: (role) => session.update((s) => upsertRole(s, role)),
    send: (next, was) =>
      session.call("roles.update", {
        roleId: next.id,
        ...Object.fromEntries(FIELDS.flatMap((f) => (next[f] === was[f] ? [] : [[f, next[f]]]))),
      }),
    read: () => session.call("roles.list", { groupId: groupId as never }).then(find),
  }
})

export const useRoleActions = (groupId: string) => {
  const session = useSession()
  const toast = useToast()
  const fail = (e: Error) => {
    toast(e.message)
    return null
  }
  const update = (role: Role, edit: (role: Role) => Role): Promise<boolean> =>
    edits(session, `${groupId} ${role.id}`)
      .change(edit)
      .then((e) => {
        if (e) fail(e)
        return e === null
      })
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
      const before = memberOf(session.getState().store, groupId, memberId)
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
