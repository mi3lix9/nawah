// A workspace server (specs/workspace-groups/SPEC.md): one company with a main Group everyone is in. What its company
// tab, its Chats and its People show, for views on any platform. Pure.
import {
  type BotWithStatus,
  type ConversationMembers,
  countsUnread,
  isMuted,
  type PersonWithStatus,
  type RoomWithUnread,
} from "@nawah/contracts"
import { shownName } from "./contacts.ts"
import { countedRooms, roomLevel } from "./notify.ts"
import { perStore } from "./perStore.ts"
import { orderedRooms, presenceOf, unreadConversations } from "./select.ts"
import type { GroupView, Store } from "./store.ts"

/** The server is one company. */
export const isWorkspace = (store: Store): boolean => store.server.rules.mode === "workspace"

/** The workspace's main Group; null on an open server, and until the server said which one it is. */
export const homeGroupId = (store: Store): string | null => (isWorkspace(store) ? store.myServer.homeGroupId : null)

/** This is the Group everyone in the company is in: nobody leaves it by themselves, and nobody deletes it. */
export const isHomeGroup = (store: Store, groupId: string): boolean => homeGroupId(store) === groupId

/** The workspace's main Group once loaded. */
export const homeGroup = (store: Store): GroupView | undefined => {
  const id = homeGroupId(store)
  return id === null ? undefined : store.groups[id]
}

/** The Room the company tab opens with on a wide screen: the last one I had open, else the first I can see. */
export const homeRoom = (store: Store, lastRoomId: string | null): RoomWithUnread | null => {
  const view = homeGroup(store)
  if (!view) return null
  return view.rooms.find((r) => r.room.id === lastRoomId) ?? orderedRooms(view)[0] ?? null
}

/** The store as the Chats tab lists it: without the main Group, whose Rooms are the company tab. An open server's is as it is. */
export const chatsOf = perStore((store: Store): Store => {
  const id = homeGroupId(store)
  return id === null ? store : { ...store, home: store.home.filter((r) => r.type !== "group" || r.group.id !== id) }
})

/** The Chats tab's badge: conversations with something unread, muted ones left out. */
export const chatsUnread = (store: Store, now: number = Date.now()): number => unreadConversations(chatsOf(store), now)

/** The company tab's mark: I'm mentioned in one of its Rooms, else one of them is unread; muted ones say nothing. */
export const companyMark = (store: Store, now: number = Date.now()): "mention" | "unread" | null => {
  const id = homeGroupId(store)
  const row = store.home.find((r) => r.type === "group" && r.group.id === id)
  if (row?.type !== "group" || isMuted(row.mutedUntil, now)) return null
  const rooms = store.groups[row.group.id]?.rooms
  const mentioned = rooms
    ? rooms.some((r) => r.mentioned && countsUnread(r, roomLevel(r.level, row.level), r.mutedUntil, now))
    : row.mentioned
  return mentioned ? "mention" : countedRooms(store, row, now) > 0 ? "unread" : null
}

/** What was typed in a search, ready to compare: lowercase, without a leading `@` or `#`. */
const searchWords = (query: string): string => query.trim().toLowerCase().replace(/^[@#]/, "")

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
    store.home.flatMap((r) =>
      r.type === "group"
        ? []
        : r.conversation.kind === "bot-chat"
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
