// Group rules the screens share: who edits, the menu, header words. No React here.
import type { GroupView } from "@nawah/client"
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
