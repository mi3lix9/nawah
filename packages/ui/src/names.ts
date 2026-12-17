// Name and status helpers with no DOM: shared by the web, @nawah/client selectors and the phone app.
import { tUi } from "./messages.ts"

/** Up to two initials: "Ali Al-Shaikh" → "AA", "atlas" → "A". */
export const initials = (name: string): string => {
  const parts = name
    .trim()
    .split(/[\s-]+/)
    .filter((p) => /[\p{L}\p{N}]/u.test(p))
  const letters = parts.map((p) => [...p].find((c) => /[\p{L}\p{N}]/u.test(c)) ?? "")
  return (letters.length > 1 ? letters[0]! + letters.at(-1)! : (letters[0] ?? "?")).toUpperCase()
}

/** Telegram's 7 peer colors (red, orange, violet, green, cyan, blue, pink), darkened just enough for white
 *  initials (AA 4.5:1). Avatars and, through `nameColor`, sender names. */
export const PEER_COLORS = ["#c84e42", "#b15f26", "#6c61df", "#31862f", "#1a8478", "#2c7dac", "#c04c68"] as const

/** A stable color for things without one (Groups), from their name. */
export const colorFor = (seed: string): string => {
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return PEER_COLORS[h % PEER_COLORS.length]!
}

/** People: online/away/dnd/offline. Bots: idle/working/needs-you/off. */
export type Dot = "online" | "away" | "dnd" | "offline" | "idle" | "working" | "needs-you" | "off"

export const dotLabel = (dot: Dot): string => tUi(`dot.${dot}`)
