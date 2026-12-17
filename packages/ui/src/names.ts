// Name and status helpers with no DOM: shared by the web, @nawah/client selectors and the phone app.

/** Up to two initials: "Ali Al-Shaikh" → "AA", "atlas" → "A". */
export const initials = (name: string): string => {
  const parts = name
    .trim()
    .split(/[\s-]+/)
    .filter((p) => /[\p{L}\p{N}]/u.test(p))
  const letters = parts.map((p) => [...p].find((c) => /[\p{L}\p{N}]/u.test(c)) ?? "")
  return (letters.length > 1 ? letters[0]! + letters.at(-1)! : (letters[0] ?? "?")).toUpperCase()
}

/** A stable color for things without one (Groups), from their name. */
export const colorFor = (seed: string): string => {
  const palette = ["#0f766e", "#2563eb", "#7c3aed", "#db2777", "#c2410c", "#15803d", "#0e7490", "#4f46e5"]
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return palette[h % palette.length]!
}

/** People: online/away/dnd/offline. Bots: idle/working/needs-you/off. */
export type Dot = "online" | "away" | "dnd" | "offline" | "idle" | "working" | "needs-you" | "off"

const dotWords: Record<Dot, string> = {
  online: "Online",
  away: "Away",
  dnd: "Do not disturb",
  offline: "Offline",
  idle: "Idle",
  working: "Working",
  "needs-you": "Needs you",
  off: "Off",
}

export const dotLabel = (dot: Dot): string => dotWords[dot]
