// Navigation: the route on screen, going places, and what a route shows. URLs and hrefs are in ./route.ts.
import { orderedRooms, type Store } from "@nawah/client"
import { router, usePathname } from "one"
import { type AppRoute, homeHref, parseRoute, threadHref } from "./route.ts"
import { setUi } from "./ui.ts"

export * from "./route.ts"

/** The route on screen. */
export const useAppRoute = (): AppRoute => parseRoute(usePathname())

/** Goes to `href`: pushes a screen on native, changes the page on the web. */
export const navigate = (href: string) => router.push(href)
/** Back to the chat list in place of this screen (a Group I'm no longer in). */
export const goHome = () => void router.replace(homeHref)
export const back = () => (router.canGoBack() ? router.back() : void router.replace(homeHref))

/** Opens a thread: the side panel on the web, a pushed screen on native. */
export const openThread = (rootId: string | null) => {
  if (process.env.ONE_PLATFORM === "web" || rootId === null)
    setUi({ threadRootId: rootId, threadsPanel: null, pinsPanel: null })
  else void navigate(threadHref(rootId))
}

/** The conversation whose messages are on screen, if any (web `openConversationId`). A multi-room Group shows its
 *  first room on a wide screen, and its rooms list on a phone. */
export const openConversationId = (route: AppRoute, store: Store, mobile: boolean): string | null => {
  switch (route._tag) {
    case "Conversation":
      return route.conversationId
    case "Room":
      return store.groups[route.groupId]?.rooms.find((r) => r.room.id === route.roomId)?.room.conversationId ?? null
    case "Group": {
      const view = store.groups[route.groupId]
      if (!view) return null
      const rooms = orderedRooms(view)
      return rooms.length === 1 || !mobile ? (rooms[0]?.room.conversationId ?? null) : null
    }
    default:
      return null
  }
}

/** The open Group, when it has 2+ rooms (it then shows its rooms list). */
export const multiRoomGroup = (route: AppRoute, store: Store) => {
  const group =
    route._tag === "Group" || route._tag === "Room" || route._tag === "GroupChannel"
      ? store.groups[route.groupId]
      : undefined
  // A linked channel shows as one more room (📢).
  return group !== undefined && orderedRooms(group).length + group.channelLinks.length > 1 ? group : undefined
}
