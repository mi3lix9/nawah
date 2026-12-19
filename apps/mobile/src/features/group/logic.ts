// Group rules the screens share: who edits, the menu, header words. No React here.
import { can, type GroupView, hoistedBlocks, orderedRooms } from "@nawah/client"
import {
  type BotWithStatus,
  type ConversationMembers,
  type GroupMember,
  type GroupRole,
  isBotMember,
  type PersonWithStatus,
  type Presence,
  type Role,
  type Room,
} from "@nawah/contracts"
import { t } from "../../i18n/index.ts"

/** Name and photo: ManageGroup. */
export const canEditGroup = (view: Pick<GroupView, "myPermissions">) => can(view.myPermissions, "ManageGroup")
/** Rooms and Sections: ManageRooms. */
export const canManageRooms = (view: Pick<GroupView, "myPermissions">) => can(view.myPermissions, "ManageRooms")

export type GroupMenuItem = "settings" | "add-room" | "invite" | "add-bot" | "leave"

/** The Group menu (one-room header, or the rooms list), each item where my permissions allow it; an owner can't leave. */
export const groupMenu = (view: Pick<GroupView, "myPermissions" | "me">): ReadonlyArray<GroupMenuItem> => [
  "settings",
  ...(canManageRooms(view) ? (["add-room"] as const) : []),
  ...(can(view.myPermissions, "CreateInvites") ? (["invite"] as const) : []),
  ...(can(view.myPermissions, "AddBots") ? (["add-bot"] as const) : []),
  ...(view.me.role === "owner" ? [] : (["leave"] as const)),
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

export type MemberRow =
  | { readonly kind: "person"; readonly p: PersonWithStatus; readonly role: GroupRole; readonly presence: Presence }
  | { readonly kind: "bot"; readonly b: BotWithStatus }

export interface MemberSection {
  readonly key: "admins" | "online" | "away" | "offline" | "bots" | `role:${string}`
  /** A role shown separately: its name (the other keys have their own words). */
  readonly title?: string
  readonly rows: ReadonlyArray<MemberRow>
}

/**
 * The web's members panel grouping (Discord's): roles shown separately (`hoist`) as their own blocks, highest first,
 * for members who are here; without any, owner and admins who are here. Then everyone else as Online (Do not
 * disturb included), Away and Offline, then Bots. Empty sections are left out; names sort within one.
 */
export const memberSections = (
  members: ConversationMembers,
  roles: ReadonlyArray<GroupMember>,
  presenceOf: (p: PersonWithStatus) => Presence,
  groupRoles: ReadonlyArray<Role> = [],
): ReadonlyArray<MemberSection> => {
  const roleOf = (id: string): GroupRole => roles.find((r) => r.memberId === id)?.role ?? "member"
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" })
  const people = members.people
    .map((p) => ({ kind: "person" as const, p, role: roleOf(p.person.id), presence: presenceOf(p) }))
    .sort((a, b) => byName(a.p.person.displayName, b.p.person.displayName))
  const hoisted = hoistedBlocks(
    groupRoles,
    people
      .filter((r) => r.presence !== "offline")
      .map((r) => ({ row: r, roleIds: roles.find((m) => (m.memberId as string) === r.p.person.id)?.roleIds ?? [] })),
  ).blocks
  const lead: Array<MemberSection> =
    hoisted.length > 0
      ? hoisted.map((b) => ({
          key: `role:${b.role.id}` as const,
          title: b.role.name,
          rows: b.members.map((m) => m.row),
        }))
      : [{ key: "admins", rows: people.filter((r) => r.presence !== "offline" && r.role !== "member") }]
  const placed = new Set<MemberRow>(lead.flatMap((x) => x.rows))
  const rest = people.filter((r) => !placed.has(r))
  const sections: Array<MemberSection> = [
    ...lead,
    { key: "online", rows: rest.filter((r) => r.presence === "online" || r.presence === "dnd") },
    { key: "away", rows: rest.filter((r) => r.presence === "away") },
    { key: "offline", rows: rest.filter((r) => r.presence === "offline") },
    {
      key: "bots",
      rows: [...members.bots]
        .sort((a, b) => byName(a.bot.displayName, b.bot.displayName))
        .map((b) => ({ kind: "bot" as const, b })),
    },
  ]
  return sections.filter((s) => s.rows.length > 0)
}
