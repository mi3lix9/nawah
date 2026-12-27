// How much a chat, a Group or a Room tells me: a mute with a time, and a level. What a change does here at once. Pure.
import type { Store } from "@nawah/client"
import { type ChatRef, chatRefKey, type HomeRow, type NotifyLevel, type RoomWithUnread } from "@nawah/contracts"

export const LEVELS: ReadonlyArray<NotifyLevel> = ["all", "mentions", "nothing"]

type GroupRow = Extract<HomeRow, { type: "group" }>
type RoomNotify = GroupRow["roomNotify"][number]
/** The Room is in this Group, as far as is known: from the open Group, or because it has an answer of its own. */
const hasRoom = (store: Store, row: HomeRow, chat: ChatRef): row is GroupRow =>
  row.type === "group" &&
  chat._tag === "Conversation" &&
  (row.roomNotify.some((r) => r.conversationId === chat.id) ||
    (store.groups[row.group.id]?.rooms.some((r) => r.room.conversationId === chat.id) ?? false))
/** A Room is listed in its Group's row while it has a level or a mute of its own. */
const withRoom = (list: ReadonlyArray<RoomNotify>, chat: ChatRef, room: Partial<RoomNotify>) => {
  const was = list.find((r) => r.conversationId === chat.id)
  const now = { conversationId: chat.id, level: null, mutedUntil: null, ...was, ...room } as RoomNotify
  const others = was ? list.map((r) => (r === was ? now : r)) : [...list, now]
  return others.filter((r) => r !== now || now.level !== null || now.mutedUntil !== null)
}

/** `change` on the row of `chat`, or on the Room it is. */
const changed = (
  store: Store,
  chat: ChatRef,
  row: { readonly level?: NotifyLevel; readonly mutedUntil?: number | null },
  room: { readonly level?: NotifyLevel | null; readonly mutedUntil?: number | null },
): Store => {
  const key = chatRefKey(chat)
  return {
    ...store,
    home: store.home.map((r) =>
      (r.type === "group" ? `g:${r.group.id}` : `c:${r.conversation.id}`) === key
        ? ({ ...r, ...row } as HomeRow)
        : hasRoom(store, r, chat)
          ? { ...r, roomNotify: withRoom(r.roomNotify, chat, room) }
          : r,
    ),
    groups:
      chat._tag === "Group"
        ? store.groups
        : Object.fromEntries(
            Object.entries(store.groups).map(([id, g]) =>
              g.rooms.some((r) => r.room.conversationId === chat.id)
                ? [
                    id,
                    {
                      ...g,
                      rooms: g.rooms.map((r) =>
                        r.room.conversationId === chat.id ? ({ ...r, ...room } as RoomWithUnread) : r,
                      ),
                    },
                  ]
                : [id, g],
            ),
          ),
  }
}

/** null: a Room follows its Group again; a chat tells me all. */
export const withLevel = (store: Store, chat: ChatRef, level: NotifyLevel | null): Store =>
  changed(store, chat, { level: level ?? "all" }, { level })

export const withMute = (store: Store, chat: ChatRef, until: number | null): Store =>
  changed(store, chat, { mutedUntil: until }, { mutedUntil: until })

export const isRow = (store: Store, chat: ChatRef) => rowOf(store, chat) !== undefined
const rowOf = (store: Store, chat: ChatRef) =>
  store.home.find((r) => (r.type === "group" ? `g:${r.group.id}` : `c:${r.conversation.id}`) === chatRefKey(chat))
const roomOf = (store: Store, chat: ChatRef) =>
  Object.values(store.groups)
    .flatMap((g) => g.rooms)
    .find((r) => r.room.conversationId === chat.id) ??
  store.home.flatMap((r) => (r.type === "group" ? r.roomNotify : [])).find((r) => r.conversationId === chat.id)

export const levelOf = (store: Store, chat: ChatRef): NotifyLevel | null =>
  rowOf(store, chat)?.level ?? roomOf(store, chat)?.level ?? null
export const muteOf = (store: Store, chat: ChatRef): number | null =>
  rowOf(store, chat)?.mutedUntil ?? roomOf(store, chat)?.mutedUntil ?? null

/** A mute that has run out is none: Undo must not ask for a time in the past. */
export const stillMuted = (until: number | null, now: number): number | null =>
  until !== null && until > now ? until : null
