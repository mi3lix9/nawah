// Where Back leads, and how to get there. The router keeps the history but doesn't show it, so the shell keeps the
// addresses it has seen (`trail`); a wrong guess costs a replaced entry, never a wrong screen. Pure.
import {
  type AppRoute,
  contactsHref,
  feedHref,
  groupHref,
  homeHref,
  settingsHref,
  type Side,
  underSecurity,
  withSide,
} from "./route.ts"

export type Move = "push" | "replace" | "pop"

export const nextTrail = (trail: ReadonlyArray<string>, href: string, move: Move): ReadonlyArray<string> => {
  if (trail.at(-1) === href) return trail
  if (move === "push" || trail.length === 0) return [...trail, href]
  if (move === "replace") return [...trail.slice(0, -1), href]
  const at = trail.lastIndexOf(href, -2)
  return at < 0 ? [href] : trail.slice(0, at + 1)
}

/** The address under this one: what the pane below shows. null: this is where the app starts. */
export const parentOf = (
  route: AppRoute,
  side: Side | null,
  /** This address without its side pane. */
  bare: string,
  /** The route's Group lists its Rooms on a screen of its own. */
  rooms: boolean,
): string | null => {
  if (side?._tag === "thread" && side.pins) return withSide(bare, { ...side, pins: false })
  if (side?._tag === "channel" && side.page !== "about") return withSide(bare, { _tag: "channel", page: "about" })
  if (side !== null) return bare
  switch (route._tag) {
    case "Home":
      return null
    case "Room":
    case "GroupChannel":
      return rooms ? groupHref(route.groupId) : homeHref
    case "Channel":
      return route.from === "feed" ? feedHref : homeHref
    case "Person":
      return contactsHref
    case "SettingsPage":
      return underSecurity(route.page)
        ? settingsHref("security")
        : route.page === "places"
          ? settingsHref("status-rules")
          : settingsHref()
    default:
      return homeHref
  }
}

/** How many entries to go back to reach `href`; null when it isn't behind me. */
export const stepsBack = (trail: ReadonlyArray<string>, href: string): number | null => {
  const at = trail.lastIndexOf(href, -2)
  return at < 0 ? null : trail.length - 1 - at
}
