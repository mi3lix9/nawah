// What I may do, for views on any platform (web, One, phone). Pure, no DOM. The server decides; a client only
// hides or disables a control from these and never works permissions out itself.
import { isChannelAdmin, type Permission, type PermissionSet } from "@nawah/contracts"
import { channelOfConversation } from "./channels.ts"
import { ATTACH_TABS, type AttachTab } from "./attach.ts"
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

/**
 * What I may do in a conversation: a room's own set; null for a Chat (no roles there, so every control stays as it
 * was). A room's conversation not loaded in any Group answers an empty set.
 */
export const myConversationPermissions = (store: Store, conversationId: string): PermissionSet | null => {
  // A channel: its admins do everything; others react and, with comments on, comment (threads on posts).
  const channel = channelOfConversation(store, conversationId)
  if (channel) {
    if (isChannelAdmin(store.channels[channel.id]?.membership?.role)) return null
    return channel.comments ? ["React", "SendInThreads", "CreateThreads", "AttachMedia"] : ["React"]
  }
  const conv = store.conversations[conversationId]?.conversation
  for (const view of Object.values(store.groups)) {
    const room = view.rooms.find((r) => r.room.conversationId === conversationId)
    if (room) return room.myPermissions
  }
  return conv && conv.kind === "room" ? [] : null
}

/** `can` in a conversation: always true in a Chat, else the room's flag. */
export const canIn = (store: Store, conversationId: string, flag: Permission): boolean => {
  const set = myConversationPermissions(store, conversationId)
  return set === null || can(set, flag)
}

/** The attach tabs a conversation allows: media needs AttachMedia, polls and to-do lists CreatePolls (a Chat: all). */
export const allowedAttachTabs = (store: Store, conversationId: string): ReadonlyArray<AttachTab> =>
  ATTACH_TABS.filter((tab) =>
    tab === "gallery" || tab === "file" || tab === "audio"
      ? canIn(store, conversationId, "AttachMedia")
      : tab === "poll" || tab === "todo"
        ? canIn(store, conversationId, "CreatePolls")
        : true,
  )
