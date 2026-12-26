import { type ChatRef, countsUnread, type HomeRow, isMuted, type NotifyLevel } from "@nawah/contracts"
import { homeRowRef } from "./folders.ts"
import type { Store } from "./store.ts"

// What counts in a badge: unread at the chat's level, and not muted (see NotifyLevel in packages/contracts).

type GroupRow = Extract<HomeRow, { type: "group" }>

/** The level a Room has: its own, else its Group's. */
export const roomLevel = (own: NotifyLevel | null, group: NotifyLevel): NotifyLevel => own ?? group

/** The Rooms of a Group that count, its own mute left out: from the loaded Group, else as the server counted them. */
export const countedRooms = (store: Store, row: GroupRow, now: number): number =>
  store.groups[row.group.id]?.rooms.filter((r) => countsUnread(r, roomLevel(r.level, row.level), r.mutedUntil, now))
    .length ??
  row.badgeRooms ??
  row.unreadRooms

/** Does a home row count as one unread chat now? */
export const rowCounts = (store: Store, row: HomeRow, now: number): boolean =>
  row.type === "group"
    ? !isMuted(row.mutedUntil, now) && countedRooms(store, row, now) > 0
    : countsUnread(row, row.level, row.mutedUntil, now)

/** A chat, Group or Room with an answer of its own in my notifications. */
export interface OwnNotify {
  readonly ref: ChatRef
  /** Its row in the chat list: a Room's is its Group's. */
  readonly row: HomeRow
  /** The Room; null for the whole row. Its name is null until its Group is loaded. */
  readonly room: { readonly name: string | null } | null
}

const rowsAndRooms = <A>(
  store: Store,
  ofRow: (row: HomeRow) => A | null,
  ofRoom: (room: GroupRow["roomNotify"][number]) => A | null,
): ReadonlyArray<OwnNotify & { readonly value: A }> =>
  store.home.flatMap((row) => {
    const own = ofRow(row)
    const rooms =
      row.type === "group"
        ? row.roomNotify.flatMap((r) => {
            const value = ofRoom(r)
            if (value === null) return []
            const loaded = store.groups[row.group.id]?.rooms.find((x) => x.room.conversationId === r.conversationId)
            const ref: ChatRef = { _tag: "Conversation", id: r.conversationId }
            return [{ ref, row, room: { name: loaded?.room.name ?? null }, value }]
          })
        : []
    return [...(own === null ? [] : [{ ref: homeRowRef(row), row, room: null, value: own }]), ...rooms]
  })

/** What tells me something other than every message: chats and Groups with another level, and Rooms with one of their own. */
export const ownLevels = (store: Store) =>
  rowsAndRooms<NotifyLevel>(
    store,
    (row) => (row.level === "all" ? null : row.level),
    (room) => room.level,
  )

/** What is muted now, and until when. */
export const mutedNow = (store: Store, now: number) =>
  rowsAndRooms<number>(
    store,
    (row) => (isMuted(row.mutedUntil, now) ? row.mutedUntil : null),
    (room) => (isMuted(room.mutedUntil, now) ? room.mutedUntil : null),
  )
