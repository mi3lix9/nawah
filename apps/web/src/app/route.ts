import { Schema } from "effect"
import { Route, Router } from "effect/ui"

/** Hash routes (SPEC §10.1), the same in a browser and inside T3 desktop. */
export const AppRoute = Route.union({
  Home: Route.make("/"),
  Conversation: Route.make("/c/:conversationId", { params: { conversationId: Schema.String } }),
  Group: Route.make("/g/:groupId", { params: { groupId: Schema.String } }),
  Room: Route.make("/g/:groupId/r/:roomId", { params: { groupId: Schema.String, roomId: Schema.String } }),
  Inbox: Route.make("/inbox"),
  Me: Route.make("/me"),
  New: Route.make("/new"),
  Join: Route.make("/join/:code", { params: { code: Schema.String } }),
  NotFound: Route.make("/*"),
})
export type AppRoute = typeof AppRoute.Type

export const Nav = Router.navigable(AppRoute)

export const conversationHref = (conversationId: string) => AppRoute.Conversation.href({ params: { conversationId } })
export const groupHref = (groupId: string) => AppRoute.Group.href({ params: { groupId } })
export const roomHref = (groupId: string, roomId: string) => AppRoute.Room.href({ params: { groupId, roomId } })
