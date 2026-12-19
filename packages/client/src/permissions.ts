// What I may do, for views on any platform (web, One, phone). Pure, no DOM. The server decides; a client only
// hides or disables a control from these and never works permissions out itself.
import type { Permission, PermissionSet } from "@nawah/contracts"
import type { Store } from "./store.ts"

/**
 * `flag` is in the set. A name the set carries and this client doesn't know is simply never asked for, so a server
 * with newer flags never breaks an older client. The server already expands the owner and Administrator to every flag.
 */
export const can = (set: PermissionSet, flag: Permission): boolean => set.includes(flag)

/** What I may do in the Group. Nothing for a Group not loaded yet. */
export const myGroupPermissions = (store: Store, groupId: string): PermissionSet =>
  store.groups[groupId]?.myPermissions ?? []

/** What I may do in the room (its Section's and its own overwrites included). Nothing for a room I can't see or haven't loaded. */
export const myRoomPermissions = (store: Store, roomId: string): PermissionSet => {
  for (const view of Object.values(store.groups)) {
    const room = view.rooms.find((r) => r.room.id === roomId)
    if (room) return room.myPermissions
  }
  return []
}
