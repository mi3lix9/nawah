// Search from every screen: my chats, Groups and Channels, people in my Contacts, Rooms, and the messages this device
// has, which stand in for the server's (./useSearchAll.ts) until it answers. Pure.
import {
  homeRowActivity,
  homeRowTitle,
  isMainFlow,
  isHomeGroup,
  membersWithoutChat,
  pinNoticeExcerpt,
  messageText,
  orderedRooms,
  shownName,
  type Store,
} from "@nawah/client"
import type {
  BotWithStatus,
  Channel,
  ConversationMembers,
  HomeRow,
  Message,
  PersonWithStatus,
  Room,
  RoomWithUnread,
} from "@nawah/contracts"
import { isMuted } from "@nawah/contracts"

export type FindKind = "people" | "groups" | "rooms" | "messages"
export const FIND_KINDS: ReadonlyArray<FindKind> = ["people", "groups", "rooms", "messages"]

/** What a chat is searched for: messages with these words, or only its photos, files or links. */
export type InsideKind = "photos" | "files" | "links"
export const INSIDE_KINDS: ReadonlyArray<InsideKind> = ["photos", "files", "links"]
export interface Inside {
  readonly conversationId: string
  readonly kind: InsideKind | null
}

export type FoundChat =
  | { readonly _tag: "chat"; readonly row: HomeRow }
  | { readonly _tag: "person"; readonly person: PersonWithStatus }
  | { readonly _tag: "bot"; readonly bot: BotWithStatus }
  /** `groupId`: only linked into this Group, where it opens; null: one I subscribe to. */
  | { readonly _tag: "channel"; readonly channel: Channel; readonly groupId: string | null }
export interface FoundRoom {
  readonly groupId: string
  readonly group: string
  readonly room: Room
}
export interface Found {
  readonly chats: ReadonlyArray<FoundChat>
  readonly rooms: ReadonlyArray<FoundRoom>
  readonly messages: ReadonlyArray<Message>
}

const MAX = { chats: 8, rooms: 8, messages: 20 }

/** Arabic is written with and without its marks, and hamza is often left out: all of these find each other. */
export const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")

/** What someone typed, ready to compare: "@Hussein" and "#general" mean the name. */
export const wordsOf = (query: string) => plain(query.trim().replace(/^[@#]/, ""))

/** What a photo, a file or a link is found by: its words, its file's name, and its page's title. */
export const insideHas = (m: Message, query: string) => {
  const q = plain(query.trim())
  const files = m.content?._tag === "media" ? m.content.items.map((i) => i.name) : []
  return q === "" || [messageText(m), ...files, m.linkPreview?.title ?? ""].some((x) => plain(x ?? "").includes(q))
}

/** Names that start with it come before names that have it inside. */
const rank = (name: string, q: string) => {
  const n = plain(name)
  return n.startsWith(q) ? 0 : n.includes(` ${q}`) ? 1 : n.includes(q) ? 2 : 3
}
const best = <A>(all: ReadonlyArray<A>, names: (a: A) => ReadonlyArray<string>, q: string, max: number) =>
  all
    .map((a) => ({ a, at: Math.min(...names(a).map((n) => rank(n, q))) }))
    .filter((x) => x.at < 3)
    .sort((x, y) => x.at - y.at)
    .slice(0, max)
    .map((x) => x.a)

const isGroup = (r: HomeRow) => r.type === "group"
/** A company's main Group: it is there as its Rooms, however many. */
const isMain = (store: Store, r: HomeRow) => r.type === "group" && isHomeGroup(store, r.group.id)
const personOf = (r: HomeRow) => (r.type === "conversation" ? r.members.people[0] : undefined)

/** `members`: everyone in a company, who are found without a chat too. */
export const findAll = (
  store: Store,
  query: string,
  kind: FindKind | null,
  members: ConversationMembers | null = null,
): Found => {
  const q = wordsOf(query)
  if (q === "") return { chats: [], rooms: [], messages: [] }
  const wants = (k: FindKind) => kind === null || kind === k
  // The company's main Group isn't one of my chats: its Rooms are found.
  const home = store.home.filter((r) => !isMain(store, r)).sort((a, b) => homeRowActivity(b) - homeRowActivity(a))
  const inHome = new Set(home.flatMap((r) => personOf(r)?.person.id ?? []))
  const more = members ? membersWithoutChat(store, members, "") : { people: [], bots: [] }
  const linked = store.server.rules.channels
    ? Object.values(store.groups).flatMap((g) =>
        g.channelLinks
          .filter((l) => store.channels[l.channelId] === undefined)
          .map((l) => ({ _tag: "channel" as const, channel: l.channel, groupId: g.group.id as string })),
      )
    : []
  const contacts = store.contacts.filter((p) => !inHome.has(p.person.id))
  const known = new Set(contacts.map((p) => p.person.id as string))
  const chats: ReadonlyArray<FoundChat> = [
    ...home
      .filter((r) => (isGroup(r) ? wants("groups") : wants("people")))
      .map((row) => ({ _tag: "chat" as const, row })),
    ...(wants("people")
      ? [
          ...[...contacts, ...more.people.filter((p) => !known.has(p.person.id))].map((person) => ({
            _tag: "person" as const,
            person,
          })),
          ...more.bots.map((bot) => ({ _tag: "bot" as const, bot })),
        ]
      : []),
    ...(kind === null
      ? [
          ...Object.values(store.channels).map((r) => ({
            _tag: "channel" as const,
            channel: r.channel,
            groupId: null,
          })),
          ...linked,
        ]
      : []),
  ]
  const namesOf = (c: FoundChat): ReadonlyArray<string> => {
    if (c._tag === "channel") return [c.channel.name]
    if (c._tag === "bot") return [c.bot.bot.displayName, c.bot.bot.handle]
    if (c._tag === "person") return [shownName(c.person.person), c.person.person.displayName, c.person.person.handle]
    const p = personOf(c.row)?.person
    return [homeRowTitle(c.row), ...(p ? [p.displayName, p.handle] : [])]
  }
  const rooms = Object.values(store.groups).flatMap((g) =>
    g.rooms.length > 1 || isHomeGroup(store, g.group.id)
      ? g.rooms.map((r) => ({ groupId: g.group.id as string, group: g.group.name, room: r.room }))
      : [],
  )
  return {
    chats: best(chats, namesOf, q, MAX.chats),
    rooms: wants("rooms") ? best(rooms, (r) => [r.room.name], q, MAX.rooms) : [],
    messages: wants("messages") ? messagesWith(store, q) : [],
  }
}

/** Of what this device has: loaded pages, and the last message of each chat. Newest first. */
const messagesWith = (store: Store, q: string): ReadonlyArray<Message> => {
  const all = new Map<string, Message>()
  for (const r of store.home) if (r.type === "conversation" && r.lastMessage) all.set(r.lastMessage.id, r.lastMessage)
  for (const page of Object.values(store.messages)) for (const m of page) all.set(m.id, m)
  const blocked = new Set(store.blocked.map((b) => b.person.id as string))
  return [...all.values()]
    .filter(
      (m) =>
        m.deletedAt === null &&
        m.kind !== "system" &&
        pinNoticeExcerpt(m) === null &&
        isMainFlow(m) &&
        !blocked.has(m.authorId) &&
        plain(messageText(m)).includes(q),
    )
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX.messages)
}

/** Somewhere to go: a chat (or a Group that is one), or a Room. */
export type Place = { readonly _tag: "chat"; readonly row: HomeRow } | ({ readonly _tag: "room" } & FoundRoom)

/** Of one Group, so a busy one leaves room for the others. */
const ROOMS_EACH = 3
/** Of either kind. */
const RECENT_EACH = 5

/** My Rooms, those of the Group that is newest first: in it who means me, then what is new, then where somebody spoke last. */
export const recentRooms = (store: Store): ReadonlyArray<FoundRoom & { readonly at: number }> => {
  const last = (r: RoomWithUnread) => store.messages[r.room.conversationId]?.at(-1)?.createdAt ?? 0
  const rank = (r: RoomWithUnread) => (r.mentioned ? 2 : r.unread && !isMuted(r.mutedUntil, Date.now()) ? 1 : 0)
  const each = store.home.filter(isGroup).length > 1 ? ROOMS_EACH : RECENT_EACH
  return store.home
    .flatMap((row) => {
      const view = row.type === "group" ? store.groups[row.group.id] : undefined
      if (!view || (view.rooms.length < 2 && !isMain(store, row))) return []
      return orderedRooms(view)
        .sort((a, b) => rank(b) - rank(a) || last(b) - last(a))
        .slice(0, isMain(store, row) ? each : ROOMS_EACH)
        .map(({ room }) => ({
          groupId: view.group.id as string,
          group: view.group.name,
          room,
          at: homeRowActivity(row),
        }))
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_EACH)
}

/** Recent chats and Rooms, the newest first. A Group with several Rooms is there as its Rooms. */
export const recentPlaces = (store: Store): ReadonlyArray<Place> => {
  const chats = store.home
    .filter((r) => r.type !== "group" || (r.singleRoomConversationId !== null && !isMain(store, r)))
    .map((row) => ({ _tag: "chat" as const, row, at: homeRowActivity(row) }))
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_EACH)
  const rooms = recentRooms(store).map((r) => ({ _tag: "room" as const, ...r }))
  return [...chats, ...rooms].sort((a, b) => b.at - a.at)
}

/** Groups with several Rooms that this device doesn't have yet: their Rooms can't be found until they are here. */
export const unloadedGroups = (store: Store): ReadonlyArray<string> =>
  store.home.flatMap((r) =>
    r.type === "group" && r.singleRoomConversationId === null && store.groups[r.group.id] === undefined
      ? [r.group.id as string]
      : [],
  )

/** Where a message was said: the chat's name, or its Room and Group. */
export const placeOf = (store: Store, conversationId: string): { readonly name: string; readonly group?: string } => {
  for (const g of Object.values(store.groups)) {
    const r = g.rooms.find((x) => x.room.conversationId === conversationId)
    if (r) return g.rooms.length > 1 ? { name: r.room.name, group: g.group.name } : { name: g.group.name }
  }
  const row = store.home.find((r) =>
    r.type === "group" ? r.singleRoomConversationId === conversationId : r.conversation.id === conversationId,
  )
  return { name: row ? homeRowTitle(row) : (store.channels[conversationId]?.channel.name ?? "") }
}

const RECENT = 5
/** The last searches, newest first, each once. */
export const addSearch = (last: ReadonlyArray<string>, query: string): ReadonlyArray<string> => {
  const q = query.trim()
  return q.length < 2 ? last : [q, ...last.filter((x) => plain(x) !== plain(q))].slice(0, RECENT)
}
