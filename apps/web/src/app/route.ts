import type { PrivacyKey } from "@nawah/contracts"
import { Schema } from "effect"
import { Route, Router } from "effect/ui"

export const SettingsPage = Schema.Literals([
  "profile",
  "status",
  "chat",
  "language",
  "computers",
  "bots",
  /** Privacy and Security: the six privacy rows, read receipts, Blocked people, then password and sessions. */
  "security",
  "contacts",
  "blocked",
  "privacy-lastSeen",
  "privacy-photo",
  "privacy-messages",
  "privacy-groupAdds",
  "privacy-search",
  "privacy-forwards",
])
export type SettingsPage = typeof SettingsPage.Type

/** Hash routes (SPEC §10.1), the same in a browser and inside T3 desktop. */
export const AppRoute = Route.union({
  Home: Route.make("/"),
  Conversation: Route.make("/c/:conversationId", { params: { conversationId: Schema.String } }),
  Group: Route.make("/g/:groupId", { params: { groupId: Schema.String } }),
  Room: Route.make("/g/:groupId/r/:roomId", { params: { groupId: Schema.String, roomId: Schema.String } }),
  Settings: Route.make("/settings"),
  SettingsPage: Route.make("/settings/:page", { params: { page: SettingsPage } }),
  /** The old Me page: shows Settings. */
  Me: Route.make("/me"),
  Join: Route.make("/join/:code", { params: { code: Schema.String } }),
  NotFound: Route.make("/*"),
})
export type AppRoute = typeof AppRoute.Type

export const Nav = Router.navigable(AppRoute)

export const conversationHref = (conversationId: string) => AppRoute.Conversation.href({ params: { conversationId } })
export const groupHref = (groupId: string) => AppRoute.Group.href({ params: { groupId } })
export const roomHref = (groupId: string, roomId: string) => AppRoute.Room.href({ params: { groupId, roomId } })
export const settingsHref = (page: SettingsPage) => AppRoute.SettingsPage.href({ params: { page } })

/** A privacy page's key ("privacy-photo" → "photo"); null for any other page. */
export const privacyKeyOf = (page: SettingsPage | null): PrivacyKey | null =>
  page?.startsWith("privacy-") ? (page.slice("privacy-".length) as PrivacyKey) : null

/** Pages under Privacy and Security: Back goes there, and its row stays current beside them. */
export const underSecurity = (page: SettingsPage | null) => page === "blocked" || privacyKeyOf(page) !== null

/** Settings, Settings › a page, or the old /me; null elsewhere. `page` is null on the bare list. */
export const settingsRoute = (route: AppRoute): { page: SettingsPage | null } | null =>
  route._tag === "SettingsPage"
    ? { page: route.params.page }
    : route._tag === "Settings" || route._tag === "Me"
      ? { page: null }
      : null
