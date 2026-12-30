// Where Back leads, and how to get there. The router keeps the history but doesn't show it, so the shell keeps the
// addresses it has seen (`trail`); a wrong guess costs a replaced entry, never a wrong screen. Pure.
import {
  type AppRoute,
  contactsHref,
  feedHref,
  groupHref,
  groupSettingsHref,
  homeHref,
  settingsAbove,
  settingsHref,
  type Side,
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
    case "GroupSettings":
      return route.page === null
        ? groupHref(route.groupId)
        : route.page === "sections"
          ? groupSettingsHref(route.groupId, "rooms")
          : route.part !== null
            ? groupSettingsHref(route.groupId, route.page, route.id!)
            : route.id !== null
              ? groupSettingsHref(route.groupId, route.page)
              : groupSettingsHref(route.groupId)
    case "Channel":
      return route.from === "feed" ? feedHref : homeHref
    case "Person":
      return contactsHref
    case "SettingsPage":
      return settingsAbove(route)
    case "Policy":
      return settingsHref("about")
    default:
      return homeHref
  }
}

/** Photos, Pinned or Threads opened from a chat's details: the address of those. `self` may not be in the trail yet. */
export const beforeInDetails = (trail: ReadonlyArray<string>, side: Side | null, bare: string): string | null => {
  if (side?._tag !== "media" && side?._tag !== "pins" && side?._tag !== "threads") return null
  const details = withSide(bare, { _tag: "members" })
  const before = trail.at(-1) === withSide(bare, side) ? trail.at(-2) : trail.at(-1)
  return before === details ? details : null
}

/** Where Group settings was opened from: the last address before it that was in the same Group. */
export const beforeGroupSettings = (trail: ReadonlyArray<string>, groupId: string): string => {
  const group = groupHref(groupId)
  const settings = groupSettingsHref(groupId)
  const from = trail.findLast((x) => !x.startsWith(settings))
  return from !== undefined && (from === group || from.startsWith(`${group}/`) || from.startsWith(`${group}?`))
    ? from
    : group
}

/** How many entries to go back to reach `href`; null when it isn't behind me. */
export const stepsBack = (trail: ReadonlyArray<string>, href: string): number | null => {
  const at = trail.lastIndexOf(href, -2)
  return at < 0 ? null : trail.length - 1 - at
}
