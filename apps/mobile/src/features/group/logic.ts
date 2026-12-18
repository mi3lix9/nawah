// Group rules the screens share: who edits, the menu, header words. No React here.
import { type GroupView, orderedRooms } from "@nawah/client"
import { type ConversationMembers, type GroupMember, type GroupRole, isBotMember, type Room } from "@nawah/contracts"
import { t } from "../../i18n/index.ts"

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
  const words = t("group.members", { count: people })
  return bots ? `${words} · ${t("group.bots", { count: bots })}` : words
}

/** Header words: a one-room Group (or the rooms list) is the Group; a room of a bigger Group names the room. */
export const groupTitles = (view: GroupView, room: Room | null) =>
  room && view.rooms.length > 1
    ? { title: `#${room.name}`, sub: view.group.name }
    : { title: view.group.name, sub: memberLine(view) }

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

type RoomRow = GroupView["rooms"][number]

/** Where a room lands one step up (-1) or down (1) among its Section's rooms: between the next two; null at the end. */
export const stepPosition = (siblings: ReadonlyArray<RoomRow>, i: number, by: -1 | 1): number | null => {
  const a = siblings[i + by]
  if (!a) return null
  const b = siblings[i + 2 * by]
  return b ? (a.room.position + b.room.position) / 2 : a.room.position + by
}

/** The position after the last room of a Section (null: no Section), for a room moved there. */
export const endOf = (view: GroupView, sectionId: string | null) =>
  Math.max(-1, ...view.rooms.filter((r) => r.room.sectionId === sectionId).map((r) => r.room.position)) + 1

/**
 * The Rooms tab: rooms under their Sections in sidebar order, rooms with no Section first. An empty Section
 * shows only to those who can fill it; the no-Section bucket only with rooms in it.
 */
export const roomBuckets = (view: GroupView, canEdit: boolean) => {
  const rooms = orderedRooms(view)
  const sections = [
    { id: null as string | null, name: null as string | null },
    ...[...view.sections].sort((a, b) => a.position - b.position).map((x) => ({ id: x.id as string, name: x.name })),
  ]
  return sections
    .map((section) => ({ section, rooms: rooms.filter((r) => r.room.sectionId === section.id) }))
    .filter((g) => g.rooms.length > 0 || (canEdit && g.section.id !== null))
}

/** A member search: an empty query matches everyone; else any word containing it, any case. */
export const matches = (query: string, ...words: ReadonlyArray<string>) => {
  const q = query.trim().toLowerCase()
  return q === "" || words.some((w) => w.toLowerCase().includes(q))
}
