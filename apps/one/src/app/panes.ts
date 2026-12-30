// Which panes an address opens, and where each one stands. Pure: the Shell draws it, its tests read it.
import { EDGE, HINGE, type Layout, MIN_SIDE, sideOf } from "./layoutRule.ts"
import type { AppRoute, Side } from "./route.ts"

/** From the bottom to the top of the pile: with one pane, the last open one is on screen. */
export const PANES = ["list", "rooms", "main", "side"] as const
export type PaneId = (typeof PANES)[number]

/** The strip of chat photos beside an open Group's Rooms. */
export const STRIP = 60
/** The Rooms when both lists stand side by side (`xlarge`). */
export const ROOMS = 270
/** A conversation is never narrower. */
export const MIN_MAIN = 400

export interface Want {
  readonly rooms: boolean
  readonly main: boolean
  readonly side: boolean
}

/** What the address on screen opens. The list is always there, under the rest. */
export const wantOf = (
  route: AppRoute,
  side: Side | null,
  is: {
    /** The route's Group has several Rooms (or isn't loaded yet and isn't known to have one). */
    readonly rooms: boolean
    /** The route is a workspace's main Group: its Rooms are the list. */
    readonly home: boolean
    /** Not there, or not for me: the main pane says so. */
    readonly missing: boolean
    /** A Bot chat whose Threads are its Rooms, and whose open Thread is the conversation itself. */
    readonly botThreads: boolean
  },
): Want => {
  const rooms = is.rooms && !is.home && !is.missing
  const open = { rooms, side: side !== null && !(side._tag === "thread" && is.botThreads) }
  switch (route._tag) {
    case "Home":
    case "Company":
    case "Feed":
    case "Contacts":
    case "Settings":
    case "Me":
      return { ...open, rooms: false, main: false }
    // With one pane the Rooms stay under it, for a drag back; beside it the list pane holds its pages (./Shell.tsx).
    case "GroupSettings":
      return { ...open, main: true, side: false }
    case "Group":
      return { ...open, main: is.missing || !(is.rooms || is.home) }
    default:
      return { ...open, main: true }
  }
}

export interface Box {
  /** Distance from the window's start and end edges; `width` null fills what is between them. */
  readonly start: number | null
  readonly end: number | null
  readonly width: number | null
  readonly shown: boolean
  /** Where it goes when it isn't shown, from its own place: positive is toward the end. */
  readonly away: number
}

export interface Placed {
  readonly boxes: Readonly<Record<PaneId, Box>>
  /** The pane opened last: with one pane, the one on screen. Members kept open beside a Room don't count. */
  readonly top: PaneId
  /** The list is the strip of photos: alone, when I closed it, or with the Rooms beside it in the same card. */
  readonly strip: boolean
  /** That strip is all there is of the list: I closed it. */
  readonly closed: boolean
  /** The conversation's width. */
  readonly mainWidth: number
  /** The side pane's width beside the conversation, and the most it can take there; null where it can't be set. */
  readonly side: { readonly width: number; readonly max: number } | null
  /** There is room for a side pane beside the list and the conversation. */
  readonly canDock: boolean
  /** The side pane has taken the list's place. */
  readonly displaced: boolean
}

/** The pane's start edge, however it is anchored. */
export const startOf = (box: Box, width: number) => box.start ?? width - (box.end ?? 0) - (box.width ?? 0)

const full = (shown: boolean, away: number): Box => ({ start: 0, end: 0, width: null, shown, away })

/**
 * `dock`: a pane I keep open beside the conversation when there is room (Members). `hidden`: I closed the list; its
 * strip of photos stays.
 */
export const placePanes = (
  layout: Layout,
  want: Want,
  o: { readonly dock: boolean; readonly hidden: boolean },
): Placed => {
  const { width, listWidth, sideWidth } = layout
  if (layout.panes === 1)
    return {
      boxes: {
        list: full(true, 0),
        rooms: full(want.rooms, width),
        main: full(want.main, width),
        side: full(want.side, width),
      },
      top: want.side ? "side" : want.main ? "main" : want.rooms ? "rooms" : "list",
      strip: false,
      closed: false,
      side: null,
      mainWidth: width,
      canDock: false,
      displaced: false,
    }
  const book = layout.fold === "book"
  // A conversation would straddle the hinge without the list.
  const closed = o.hidden && !book
  const rooms = want.rooms && !closed
  const both = layout.size === "xlarge" && rooms && !book
  const listSpan = closed ? STRIP : listWidth
  const lists = EDGE + listSpan + (both ? EDGE + ROOMS : 0)
  // Under 840, or on one half of a book, the side pane covers the conversation.
  const covers = width < 840 || book
  const usual = Math.min(sideWidth, sideOf(layout.size))
  const canDock = !covers && width - lists - usual - EDGE >= MIN_MAIN
  const side = want.side || (o.dock && canDock)
  const beside = side && !covers
  const displaced = beside && !canDock
  const gone = -(lists + EDGE)
  const mainStart = book ? layout.foldAt! + HINGE / 2 : displaced ? 0 : lists
  // However wide I want it, the conversation keeps its own.
  const sideMax = Math.max(MIN_SIDE, width - mainStart - EDGE - MIN_MAIN)
  const sideSpan = Math.min(sideWidth, sideMax)
  return {
    boxes: {
      list: { start: EDGE, end: null, width: listSpan, shown: !displaced, away: gone },
      rooms: both
        ? { start: EDGE + listWidth + EDGE, end: null, width: ROOMS, shown: !displaced, away: gone }
        : {
            start: EDGE + STRIP,
            end: null,
            width: listWidth - STRIP,
            shown: rooms && !displaced,
            // Rooms come and go in place; with the whole card they slide.
            away: rooms ? gone : 0,
          },
      main: {
        start: mainStart,
        end: beside ? sideSpan + EDGE : 0,
        width: null,
        shown: !(side && covers),
        away: 0,
      },
      side: covers
        ? { start: mainStart + (book ? 0 : EDGE), end: EDGE, width: null, shown: side, away: width - mainStart }
        : { start: null, end: EDGE, width: sideSpan, shown: side, away: sideSpan + 2 * EDGE },
    },
    top: want.side ? "side" : "main",
    strip: closed || (rooms && !both),
    closed,
    side: beside ? { width: sideSpan, max: sideMax } : null,
    mainWidth: width - mainStart - (beside ? sideSpan + EDGE : 0),
    canDock,
    displaced,
  }
}
