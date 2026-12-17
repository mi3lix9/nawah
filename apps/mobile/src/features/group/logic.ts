// Group rules the screens share: who edits, the menu, header words, photos. No React here.
import type { GroupView, Store } from "@nawah/client"
import {
  type ConversationMembers,
  type Group,
  type GroupMember,
  type GroupPhoto,
  type GroupRole,
  isBotMember,
  type Person,
  MAX_PHOTO_BYTES,
  type Room,
} from "@nawah/contracts"

export const canEditGroup = (role: GroupRole) => role !== "member"

export type GroupMenuItem = "settings" | "add-room" | "invite" | "add-bot" | "leave"

/** The Group menu (one-room header, or the rooms list): an owner can't leave, only editors add rooms. */
export const groupMenu = (role: GroupRole): ReadonlyArray<GroupMenuItem> => [
  "settings",
  ...(canEditGroup(role) ? (["add-room"] as const) : []),
  "invite",
  "add-bot",
  ...(role === "owner" ? [] : (["leave"] as const)),
]

const memberLine = (view: GroupView) => {
  const people = view.members.filter((m) => !isBotMember(m.memberId)).length
  const bots = view.members.length - people
  return `${people} member${people === 1 ? "" : "s"}${bots ? ` · ${bots} Bot${bots === 1 ? "" : "s"}` : ""}`
}

/** Header words: a one-room Group (or the rooms list) is the Group; a room of a bigger Group names the room. */
export const groupTitles = (view: GroupView, room: Room | null) =>
  room && view.rooms.length > 1
    ? { title: `#${room.name}`, sub: view.group.name }
    : { title: view.group.name, sub: memberLine(view) }

/** The cache key for `groups.photo`; null when there is no photo to fetch. */
export const photoKey = (g: Group) => (g.photoUpdatedAt === null ? null : `${g.id}:${g.photoUpdatedAt}`)

/** The cache key for `people.photo`; null when there is no photo to fetch. */
export const personPhotoKey = (p: Person) => (p.photoUpdatedAt === null ? null : `p:${p.id}:${p.photoUpdatedAt}`)

/** A person the store knows (me, or a member of a loaded conversation), for their photo; null otherwise. */
export const personOf = (store: Store, id: string): Person | null => {
  if (store.me?.person.id === id) return store.me.person
  for (const c of [...store.home, ...Object.values(store.conversations)]) {
    if (!("members" in c)) continue
    const p = c.members.people.find((x) => x.person.id === id)
    if (p) return p.person
  }
  return null
}

/** Photos by `photoKey` or `personPhotoKey`, the `limit` most recently used; a new photo replaces its old one. */
export const photoCache = (limit: number) => {
  const m = new Map<string, string>()
  return {
    get: (key: string) => {
      const v = m.get(key)
      if (v !== undefined) {
        m.delete(key)
        m.set(key, v)
      }
      return v
    },
    /** Reads without touching the eviction order (safe during render). */
    peek: (key: string) => m.get(key),
    set: (key: string, uri: string) => {
      const group = key.slice(0, key.lastIndexOf(":") + 1)
      for (const k of m.keys()) if (k.startsWith(group)) m.delete(k)
      m.set(key, uri)
      if (m.size > limit) m.delete(m.keys().next().value!)
    },
    clear: () => m.clear(),
  }
}

export const photoUri = (p: GroupPhoto) => `data:${p.contentType};base64,${p.data}`

/** Whether base64 decodes to at most MAX_PHOTO_BYTES, the server's limit. */
export const fitsPhoto = (base64: string) =>
  (base64.length / 4) * 3 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0) <= MAX_PHOTO_BYTES

const rank = { owner: 0, admin: 1, member: 2 } satisfies Record<GroupRole, number>

/** Settings' member list: people by role, then Bots, each with its Group role. */
export const settingsMembers = (members: ConversationMembers, roles: ReadonlyArray<GroupMember>) => {
  const roleOf = (id: string): GroupRole => roles.find((r) => r.memberId === id)?.role ?? "member"
  const people = members.people
    .map((p) => ({ kind: "person" as const, id: p.person.id as string, role: roleOf(p.person.id), person: p }))
    .sort((a, b) => rank[a.role] - rank[b.role])
  const bots = members.bots.map((b) => ({
    kind: "bot" as const,
    id: b.bot.id as string,
    role: roleOf(b.bot.id),
    bot: b,
  }))
  return [...people, ...bots]
}
