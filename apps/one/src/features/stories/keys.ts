// Phones and tablets move through stories by touch: no keys to bind.
export type StoryKey = "next" | "prev" | "nextOwner" | "prevOwner"

export const bindStoryKeys =
  (_rtl: boolean, _on: (k: StoryKey) => void): (() => void) =>
  () => {}
