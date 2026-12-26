import { countsUnread, type HomeRow, isMuted, type NotifyLevel } from "@nawah/contracts"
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
