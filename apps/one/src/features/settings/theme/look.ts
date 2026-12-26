// One look of a ready theme in mine. Pure.
import { customTheme, type NawahTheme } from "@nawah/ui/theme"

/** `accent`: buttons and links. `bubble`: my bubbles. */
export type Look = "accent" | "bubble"

/** `mine` with that look of `ready`, by day and by night: many ready themes have another color at night. */
export const withLook = (mine: NawahTheme, ready: NawahTheme, what: Look): NawahTheme => {
  const own = what === "accent" ? ready.accent : (ready.bubble ?? [ready.accent])
  // Compared with nothing, so each scheme's own color gives way.
  const next = customTheme({ ...mine, [what]: undefined }, { ...mine, [what]: own })
  const look = (s: "light" | "dark") => {
    const color = ready[s]?.[what]
    return color || next[s] ? { [s]: { ...next[s], ...(color ? { [what]: color } : {}) } } : {}
  }
  return { ...next, ...look("light"), ...look("dark") }
}
