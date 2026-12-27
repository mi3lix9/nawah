// Phones and tablets move through Stories by touch: no keys to bind.
export type StoryKey = "next" | "prev" | "nextOwner" | "prevOwner" | "pause"

export const bindStoryKeys =
  (_rtl: boolean, _on: (k: StoryKey) => void): (() => void) =>
  () => {}
