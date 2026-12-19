// Test fixtures build Group views by hand; this gives them what `groups.get` answers about my permissions, from my
// fixture role: everything for an owner or admin (an `Administrator` role), the `@everyone` defaults for a member.
import { EVERYONE_DEFAULT, PERMISSIONS } from "@nawah/contracts"

type ViewLike = {
  readonly me: { readonly role: string }
  readonly rooms: ReadonlyArray<object>
  readonly myPermissions?: ReadonlyArray<string>
}

export const permsOf = (role: string): ReadonlyArray<string> =>
  role === "member" ? [...EVERYONE_DEFAULT] : [...PERMISSIONS]

/** Each view of a `store.groups` record, with `myPermissions` on the Group and its rooms (kept when already set). */
export const permitted = <R extends Record<string, unknown>>(groups: R): R =>
  Object.fromEntries(
    Object.entries(groups).map(([k, v]) => {
      const view = v as ViewLike
      if (!view?.me) return [k, v]
      const perms = view.myPermissions ?? permsOf(view.me.role)
      return [
        k,
        {
          ...view,
          myPermissions: perms,
          rooms: view.rooms.map((r) => ("myPermissions" in r ? r : { ...r, myPermissions: perms })),
        },
      ]
    }),
  ) as R
