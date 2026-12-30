// Catch up (specs/workspace-groups/SPEC.md §4): a workspace's conversations with something new for me, one circle each,
// and the pages its viewer goes through. Pure.
import { countsUnread, type HomeRow, isMuted, type NotifyLevel, type RoomWithUnread } from "@nawah/contracts"
import { countedRooms, roomLevel, rowCounts } from "./notify.ts"
import { firstUnread, needsOlder } from "./receipts.ts"
import { homeRowTitle, orderedRooms } from "./select.ts"
import { homeRowActivity, homeRowKey, type Store } from "./store.ts"
import { homeGroupId } from "./workspace.ts"

type GroupRow = Extract<HomeRow, { readonly type: "group" }>
type ConversationRow = Extract<HomeRow, { readonly type: "conversation" }>

/** One conversation to read: a Chat, a Bot chat or a Room. */
export interface CatchUpPage {
  readonly conversationId: string
  /** The Room's Group; null for a Chat. */
  readonly groupId: string | null
  /** It is here because someone mentioned me. */
  readonly mentioned: boolean
}

/** One circle. */
export type CatchUpItem = { readonly key: string; readonly name: string; readonly at: number } & (
  | { readonly kind: "chat"; readonly row: ConversationRow; readonly page: CatchUpPage }
  | { readonly kind: "room"; readonly room: RoomWithUnread["room"]; readonly page: CatchUpPage }
  /** Another Group: a page for each of its Rooms with something new. `pages` is null until the Group is loaded. */
  | {
      readonly kind: "group"
      readonly row: GroupRow
      readonly rooms: number
      readonly mentioned: boolean
      readonly pages: ReadonlyArray<CatchUpPage> | null
    }
)

/** A mention comes through a mute, but not through the level that lets nothing through (see NotifyLevel). */
const calls = (mentioned: boolean, level: NotifyLevel) => mentioned && level !== "nothing"

/** The last message's time, once the Room's messages are here; until then its Group's. */
const roomAt = (store: Store, conversationId: string, row: GroupRow) =>
  store.messages[conversationId]?.at(-1)?.createdAt ?? row.lastActivityAt

const ofChat = (store: Store, row: ConversationRow, now: number): ReadonlyArray<CatchUpItem> => {
  // Someone I don't know who asks to chat waits in a place of their own.
  if (row.conversation.request !== null || !(rowCounts(store, row, now) || calls(row.mentioned, row.level))) return []
  const page = { conversationId: row.conversation.id, groupId: null, mentioned: row.mentioned }
  return [{ kind: "chat", key: homeRowKey(row), name: homeRowTitle(row), at: homeRowActivity(row), row, page }]
}

const ofGroup = (store: Store, row: GroupRow, main: boolean, now: number): ReadonlyArray<CatchUpItem> => {
  const view = store.groups[row.group.id]
  const group = { kind: "group", key: homeRowKey(row), name: row.group.name, at: row.lastActivityAt, row } as const
  if (!view) {
    const mentioned = calls(row.mentioned, row.level)
    if (main || !(rowCounts(store, row, now) || mentioned)) return []
    return [{ ...group, rooms: countedRooms(store, row, now), mentioned, pages: null }]
  }
  const rooms = orderedRooms(view)
  const named = rooms.filter((r) => calls(r.mentioned, roomLevel(r.level, row.level)))
  const rest =
    main || isMuted(row.mutedUntil, now)
      ? []
      : rooms.filter((r) => !named.includes(r) && countsUnread(r, roomLevel(r.level, row.level), r.mutedUntil, now))
  const page = (r: RoomWithUnread, mentioned: boolean): CatchUpPage => ({
    conversationId: r.room.conversationId,
    groupId: row.group.id,
    mentioned,
  })
  return [
    ...named.map((r): CatchUpItem => ({
      kind: "room",
      key: `r:${r.room.id}`,
      name: r.room.name,
      at: roomAt(store, r.room.conversationId, row),
      room: r.room,
      page: page(r, true),
    })),
    ...(rest.length > 0
      ? [{ ...group, rooms: rest.length, mentioned: false, pages: rest.map((r) => page(r, false)) }]
      : []),
  ]
}

/**
 * What to catch up on, latest first: unread Chats, Bot chats and other Groups, and every Room where I'm mentioned.
 * Nothing muted, unless I'm mentioned. Empty on an open server, and until the workspace said which Group is its main one.
 */
export const catchUp = (store: Store, now: number): ReadonlyArray<CatchUpItem> => {
  const home = homeGroupId(store)
  if (home === null) return []
  return store.home
    .flatMap((row) =>
      row.type === "group" ? ofGroup(store, row, row.group.id === home, now) : ofChat(store, row, now),
    )
    .sort((a, b) => b.at - a.at)
}

/** What a circle leads to; null while its Group isn't loaded. */
export const pagesOfItem = (item: CatchUpItem): ReadonlyArray<CatchUpPage> | null =>
  item.kind === "group" ? item.pages : [item.page]

/** Every page, from the circle `from` on; those before it come last, so the end is the end of all of them. */
export const catchUpPages = (items: ReadonlyArray<CatchUpItem>, from: string | null): ReadonlyArray<CatchUpPage> => {
  const at = Math.max(
    0,
    items.findIndex((i) => i.key === from),
  )
  return [...items.slice(at), ...items.slice(0, at)].flatMap((i) => pagesOfItem(i) ?? [])
}

/** How many new messages a conversation has, as far as they are loaded; null when they aren't. `more`: there are older
 *  ones that aren't here. */
export const newCount = (
  store: Store,
  conversationId: string,
  since?: number,
): { readonly count: number; readonly more: boolean } | null => {
  const list = store.messages[conversationId]
  const seq = since ?? store.conversations[conversationId]?.lastReadSeq
  if (!list || seq === undefined) return null
  return {
    count: firstUnread(list, seq, store.me?.person.id ?? null)?.count ?? 0,
    more: needsOlder(list, seq),
  }
}
