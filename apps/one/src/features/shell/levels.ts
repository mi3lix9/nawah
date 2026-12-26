// How much a chat, a Group or a Room tells me: a mute with a time, and a level. The same items in every menu, and what
// they change here at once. Pure.
import { roomLevel, type Store } from "@nawah/client"
import {
  type ChatRef,
  chatRefKey,
  countsUnread,
  type HomeRow,
  isMuted,
  type NotifyLevel,
  type RoomWithUnread,
} from "@nawah/contracts"

export const LEVELS: ReadonlyArray<NotifyLevel> = ["all", "mentions", "nothing"]

const roomRef = (id: string): ChatRef => ({ _tag: "Conversation", id: id as never })
export const refOfRoom = (r: RoomWithUnread) => roomRef(r.room.conversationId)

/** The level of a Room's Group, from its row in the list. */
export const groupLevel = (store: Store, groupId: string): NotifyLevel =>
  store.home.find((r): r is Extract<HomeRow, { type: "group" }> => r.type === "group" && r.group.id === groupId)
    ?.level ?? "all"

/** Whether a Room's unread mark is loud: it counts at its level and isn't muted. */
export const roomCounts = (store: Store, groupId: string, r: RoomWithUnread, now: number): boolean =>
  countsUnread(r, roomLevel(r.level, groupLevel(store, groupId)), r.mutedUntil, now)

export const roomIsMuted = (r: RoomWithUnread, now: number) => isMuted(r.mutedUntil, now)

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
      (r.type === "group" ? `g:${r.group.id}` : `c:${r.conversation.id}`) === key ? ({ ...r, ...row } as HomeRow) : r,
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

const rowOf = (store: Store, chat: ChatRef) =>
  store.home.find((r) => (r.type === "group" ? `g:${r.group.id}` : `c:${r.conversation.id}`) === chatRefKey(chat))
const roomOf = (store: Store, chat: ChatRef) =>
  Object.values(store.groups)
    .flatMap((g) => g.rooms)
    .find((r) => r.room.conversationId === chat.id)

export const levelOf = (store: Store, chat: ChatRef): NotifyLevel | null =>
  rowOf(store, chat)?.level ?? roomOf(store, chat)?.level ?? null
export const muteOf = (store: Store, chat: ChatRef): number | null =>
  rowOf(store, chat)?.mutedUntil ?? roomOf(store, chat)?.mutedUntil ?? null
