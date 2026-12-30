// Navigation: the address on screen, going places, Back, and what a route shows. URLs are in ./route.ts, the rule for
// Back in ./trail.ts. Everything here goes through the router, so the browser's Back and a link always agree with it.
import {
  groupOfConversation,
  homeRoom,
  isHomeGroup,
  isWorkspace,
  orderedRooms,
  sameId,
  type Store,
} from "@nawah/client"
import { router, useActiveParams, usePathname } from "one"
import { useMemo } from "react"
import {
  type AppRoute,
  type GroupPage,
  groupHref,
  groupSettingsHref,
  homeHref,
  parseRoute,
  type ScopePart,
  settingsHref,
  type Side,
  sideOf,
  withSide,
} from "./route.ts"
import {
  beforeGroupSettings,
  beforeInDetails,
  groupRoot,
  type InCompany,
  type Move,
  nextTrail,
  parentOf,
  stepsBack,
} from "./trail.ts"
import { getUi, setUi } from "./ui.ts"

export * from "./route.ts"

/** The route on screen. */
export const useAppRoute = (): AppRoute => {
  const path = usePathname()
  return useMemo(() => parseRoute(path), [path])
}

/** The address on screen: its path, what the path names, and the side pane beside it. */
export const useAddress = () => {
  const path = usePathname()
  const { thread, side } = useActiveParams<{ thread?: string; side?: string }>()
  return useMemo(() => ({ path, route: parseRoute(path), side: sideOf({ thread, side }) }), [path, thread, side])
}

export interface Here {
  readonly path: string
  readonly route: AppRoute
  readonly side: Side | null
  /** The route's Group lists its Rooms on a screen of its own (`parentOf`). */
  readonly rooms: boolean
  readonly company: InCompany
}
let here: Here = { path: homeHref, route: { _tag: "Home" }, side: null, rooms: false, company: null }
let trail: ReadonlyArray<string> = []
let move: Move = "push"

/** This change of address is the app's own, not a link opened from outside (another app, a notification). */
let own = false

/** The shell says where it is, on every change of address. */
export const arrived = (now: Here) => {
  // A link from outside shows what it names: a sheet left open would cover it. The web loads the page again for one.
  if (process.env.ONE_PLATFORM !== "web" && !own && withSide(now.path, now.side) !== withSide(here.path, here.side))
    setUi({ sheet: null, newOpen: false })
  own = false
  here = now
  trail = nextTrail(trail, withSide(now.path, now.side), move)
  move = "push"
}
/** The browser went through its own history. */
export const popped = () => {
  move = "pop"
}

export const navigate = (href: string) => {
  own = href !== withSide(here.path, here.side)
  return router.push(href)
}
/** The side pane that is open now. */
export const sideNow = () => here.side
/** `path` with the side pane that is open now: another address for the same conversation. */
export const sameSide = (path: string) => withSide(path, here.side)
/** Goes to `href` in place of this address. */
export const replace = (href: string) => {
  move = "replace"
  own = true
  return router.replace(href)
}
/** Back to the chat list in place of this screen (a Group I'm no longer in). */
export const goHome = () => void replace(homeHref)

/** Where Back leads from here; null where the app starts. */
export const parentHref = () =>
  here.route._tag === "GroupSettings" && here.route.page === null
    ? beforeGroupSettings(trail, here.route.groupId, here.company?.mine)
    : (beforeInDetails(trail, here.side, here.path) ??
      parentOf(here.route, here.side, here.path, here.rooms, here.company))

/** The side pane on screen was opened from the chat's details, and Back leads there. */
export const useInDetails = () => {
  const { path, side } = useAddress()
  return beforeInDetails(trail, side, path) !== null
}

/** Goes back to `to` if it is behind me, else puts it in place of this address. */
const goBackTo = (to: string) => {
  const steps = stepsBack(trail, to)
  if (steps === null || !router.canGoBack()) return void replace(to)
  move = "pop"
  own = true
  router.dismiss(steps)
}

/** Back, to the pane under this one: the top bar's arrow, a drag from the start edge, Escape, the system's Back. */
export const back = () => {
  if (getUi().teamRunPanel !== null) return setUi({ teamRunPanel: null })
  const to = parentHref()
  if (to !== null) goBackTo(to)
}

/** Leaves the page on screen for the pane under it: what a drag from the start edge uncovers. A Settings page two deep
 *  goes to the list, not to the page before it, which is the same pane. */
export const leavePane = () => {
  const to =
    here.side !== null
      ? here.path
      : here.route._tag === "SettingsPage"
        ? settingsHref()
        : here.route._tag === "GroupSettings"
          ? groupRoot(here.route.groupId, here.company?.mine === true)
          : parentHref()
  if (to !== null) goBackTo(to)
}
/** The Settings list, from one of its pages. */
export const goToSettings = () => goBackTo(settingsHref())
/** Out of the page on screen, whatever stands beside it: it is no longer mine. */
export const quitPage = () => goBackTo(parentOf(here.route, null, here.path, here.rooms, here.company) ?? homeHref)
/** Group settings, or one of its pages. A sheet that led here closes. */
export const openGroupSettings = (groupId: string, page?: GroupPage, id?: string, part?: ScopePart) => {
  setUi({ sheet: null })
  return void navigate(groupSettingsHref(groupId, page, id, part))
}
/** From any page of Group settings to where it was opened. */
export const leaveGroupSettings = (groupId: string) => goBackTo(beforeGroupSettings(trail, groupId, here.company?.mine))
/** Closes an open Group: all chats. */
export const backToChats = () => goBackTo(homeHref)

/** Opens a side pane beside (or over) this conversation, in place of the one that is open. */
export const openSide = (side: Side) => void navigate(withSide(here.path, side))
export const closeSide = () => {
  if (here.side !== null) goBackTo(here.path)
}
/** Opens a Thread, or closes the open one. */
export const openThread = (rootId: string | null) =>
  rootId === null ? closeSide() : openSide({ _tag: "thread", rootId, pins: false })

/** The conversation whose messages are on screen, if any. A Group with several Rooms shows its first Room beside the
 *  list, and its Rooms alone with one pane (`single`). A workspace's company tab shows its last Room, or the first;
 *  with one pane that tab and its main Group are both the list. */
export const openConversationId = (route: AppRoute, store: Store, single: boolean): string | null => {
  switch (route._tag) {
    case "Conversation":
      return route.conversationId
    case "Room":
      return store.groups[route.groupId]?.rooms.find((r) => r.room.id === route.roomId)?.room.conversationId ?? null
    case "Company":
      return single ? null : (homeRoom(store, getUi().lastRoomId)?.room.conversationId ?? null)
    case "Group": {
      if (single && isHomeGroup(store, route.groupId)) return null
      const view = store.groups[route.groupId]
      if (!view) return singleRoomOf(store, route.groupId)
      const rooms = orderedRooms(view)
      return rooms.length === 1 || !single ? (rooms[0]?.room.conversationId ?? null) : null
    }
    default:
      return null
  }
}

/** The one Room of a Group that hasn't loaded yet, from its row in the chat list. */
const singleRoomOf = (store: Store, groupId: string): string | null => {
  const row = store.home.find((r) => r.type === "group" && sameId(r.group.id, groupId))
  return row?.type === "group" ? row.singleRoomConversationId : null
}

/** The Group a route is in. */
export const groupOf = (route: AppRoute): string | null => ("groupId" in route ? route.groupId : null)

/** Where this address is on a workspace: a Room of the main Group, however it is opened, is the company tab's. */
export const inCompany = (route: AppRoute, store: Store): InCompany => {
  if (!isWorkspace(store)) return null
  const groupId =
    route._tag === "Conversation"
      ? (store.conversations[route.conversationId]?.conversation.groupId ??
        groupOfConversation(store, route.conversationId)?.view.group.id)
      : groupOf(route)
  return { mine: route._tag === "Company" || (groupId != null && isHomeGroup(store, groupId)) }
}

/** Whether a Group lists several Rooms (a linked channel is one more). Not loaded yet: what its row in the list says. */
export const hasRooms = (store: Store, groupId: string): boolean => {
  const view = store.groups[groupId]
  return view ? orderedRooms(view).length + view.channelLinks.length > 1 : singleRoomOf(store, groupId) === null
}
