// Stories' look, shared by every app: the 8 preset text-card backgrounds (a story's `background`, 0–7) and the ring
// colors on a photo (blue gradient: new stories, green: Close friends only, grey: all seen).

/** Two stops per background, top-left to bottom-right. Index = `StoryBackground`. White text reads on every one. */
export const STORY_BACKGROUNDS: ReadonlyArray<readonly [string, string]> = [
  ["#3b82f6", "#8b5cf6"],
  ["#2563eb", "#7c3aed"],
  ["#f97316", "#db2777"],
  ["#0d9488", "#2563eb"],
  ["#7c3aed", "#db2777"],
  ["#16a34a", "#0d9488"],
  ["#1e293b", "#475569"],
  ["#e11d48", "#f59e0b"],
]

/** A background as a CSS gradient; an index out of range falls back to the first. */
export const storyBackground = (index: number): string => {
  const [a, b] = STORY_BACKGROUNDS[index] ?? STORY_BACKGROUNDS[0]!
  return `linear-gradient(135deg, ${a}, ${b})`
}

export type StoryRingTone = "unseen" | "close" | "seen"

/** The ring around a photo, as a CSS background (drawn behind a gap around the photo). */
export const STORY_RING: Readonly<Record<StoryRingTone, string>> = {
  unseen: "conic-gradient(from 210deg, #38bdf8, #3b82f6, #6366f1, #38bdf8)",
  close: "linear-gradient(135deg, #4ade80, #16a34a)",
  seen: "var(--rule-strong)",
}
