// Stories' look, shared by every app: the 8 preset text-card backgrounds (a story's `background`, 0–7) and the ring
// colors on a photo (the accent: new stories, green: Close friends only, grey: all seen).

/** Two stops per background, top-left to bottom-right. Index = `StoryBackground`. White text has 4.5:1 on every one. */
export const STORY_BACKGROUNDS: ReadonlyArray<readonly [string, string]> = [
  ["#3472d8", "#8356e7"],
  ["#2563eb", "#7c3aed"],
  ["#bd5711", "#d72675"],
  ["#0b8278", "#2563eb"],
  ["#7c3aed", "#d72675"],
  ["#12863d", "#0b8278"],
  ["#1e293b", "#475569"],
  ["#e11d48", "#a26807"],
]

/** A background as a CSS gradient; an index out of range falls back to the first. */
export const storyBackground = (index: number): string => {
  const [a, b] = STORY_BACKGROUNDS[index] ?? STORY_BACKGROUNDS[0]!
  return `linear-gradient(135deg, ${a}, ${b})`
}

export type StoryRingTone = "unseen" | "close" | "seen"

/** The ring around a photo, as a CSS background (drawn behind a gap around the photo). */
export const STORY_RING: Readonly<Record<StoryRingTone, string>> = {
  unseen: "var(--accent)",
  close: "var(--ok)",
  seen: "var(--control)",
}
