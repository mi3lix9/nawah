// A workspace server (specs/server-owner/SPEC.md): one company, one Group. What its one list, its People and its
// unread badge show, for views on any platform. Pure.
import {
  type BotWithStatus,
  type ConversationMembers,
  type HomeRow,
  isMuted,
  type PersonWithStatus,
  type RoomWithUnread,
} from "@nawah/contracts"
import { shownName } from "./contacts.ts"
import { homeRowTitle, orderedRooms, presenceOf, unreadConversations } from "./select.ts"
import { type GroupView, sortHome, type Store } from "./store.ts"

export type ChatRow = Extract<HomeRow, { readonly type: "conversation" }>

/** The server is one company with one Group. */
export const isWorkspace = (store: Store): boolean => store.server.rules.mode === "workspace"

/** The workspace's Group; null on an open server, and until the server said which one it is. */
export const homeGroupId = (store: Store): string | null => (isWorkspace(store) ? store.myServer.homeGroupId : null)

/** The workspace's Group once loaded. */
export const homeGroup = (store: Store): GroupView | undefined => {
  const id = homeGroupId(store)
  return id === null ? undefined : store.groups[id]
}

/** The room Home opens with on a wide screen: the last one I had open, else the first I can see. */
export const homeRoom = (store: Store, lastRoomId: string | null): RoomWithUnread | null => {
  const view = homeGroup(store)
  if (!view) return null
  return view.rooms.find((r) => r.room.id === lastRoomId) ?? orderedRooms(view)[0] ?? null
}

/** Chats with people and Bots, latest activity first. */
export const workspaceChats = (store: Store): ReadonlyArray<ChatRow> =>
  sortHome(store.home).filter((r) => r.type === "conversation")

/** The Home (or Chats) tab's badge: unread chats, and in a workspace each unread room of its Group; muted ones don't count. */
export const homeUnread = (store: Store, now: number = Date.now()): number => {
  if (!isWorkspace(store)) return unreadConversations(store, now)
  const id = homeGroupId(store)
  const chats = workspaceChats(store).filter((r) => r.unread && !isMuted(r.mutedUntil, now)).length
  const row = store.home.find((r) => r.type === "group" && r.group.id === id)
  if (row?.type !== "group" || isMuted(row.mutedUntil, now)) return chats
  return chats + (homeGroup(store)?.rooms.filter((r) => r.unread).length ?? row.unreadRooms)
}

/** What was typed in a search, ready to compare: lowercase, without a leading `@` or `#`. */
export const searchWords = (query: string): string => query.trim().toLowerCase().replace(/^[@#]/, "")

const has = (q: string, ...words: ReadonlyArray<string>) => words.some((w) => w.toLowerCase().includes(q))

const personMatches = (p: PersonWithStatus, q: string) =>
  has(q, shownName(p.person), p.person.displayName, p.person.handle)
const botMatches = (b: BotWithStatus, q: string) => has(q, b.bot.displayName, b.bot.handle)

/** The People tab: the Group's members that match, who is online (or busy) apart from the rest, then its Bots; by name. */
export const workspacePeople = (store: Store, members: ConversationMembers, query: string) => {
  const q = searchWords(query)
  const people = members.people
    .filter((p) => personMatches(p, q))
    .sort((a, b) => shownName(a.person).localeCompare(shownName(b.person)))
  const online = (p: PersonWithStatus) => ["online", "dnd"].includes(presenceOf(store, p))
  return {
    online: people.filter(online),
    rest: people.filter((p) => !online(p)),
    bots: members.bots
      .filter((b) => botMatches(b, q))
      .sort((a, b) => a.bot.displayName.localeCompare(b.bot.displayName)),
  }
}

/** Members a search finds who aren't in the list yet: no chat with them so far, and not me. */
export const membersWithoutChat = (store: Store, members: ConversationMembers, query: string) => {
  const q = searchWords(query)
  const known = new Set(
    workspaceChats(store).flatMap((r) =>
      r.conversation.kind === "bot-chat"
        ? r.members.bots.map((b) => b.bot.id as string)
        : r.members.people.map((p) => p.person.id as string),
    ),
  )
  return {
    people: members.people.filter(
      (p) => p.person.id !== store.me?.person.id && !known.has(p.person.id) && personMatches(p, q),
    ),
    bots: members.bots.filter((b) => !known.has(b.bot.id) && botMatches(b, q)),
  }
}

/** Whether a chat in the list matches the search, by its name or handle. */
export const chatMatches = (row: ChatRow, query: string): boolean => {
  const q = searchWords(query)
  return (
    has(q, homeRowTitle(row)) ||
    (row.conversation.kind === "bot-chat"
      ? row.members.bots.some((b) => botMatches(b, q))
      : row.members.people.some((p) => personMatches(p, q)))
  )
}
