// Arrow keys in the story viewer (a keyboard is a web thing here).
export type StoryKey = "next" | "prev" | "nextOwner" | "prevOwner"

export const bindStoryKeys = (rtl: boolean, on: (k: StoryKey) => void) => {
  const key = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return
    const k: StoryKey | null =
      e.key === "ArrowRight"
        ? rtl
          ? "prev"
          : "next"
        : e.key === "ArrowLeft"
          ? rtl
            ? "next"
            : "prev"
          : e.key === "ArrowDown"
            ? "nextOwner"
            : e.key === "ArrowUp"
              ? "prevOwner"
              : null
    if (!k) return
    e.preventDefault()
    on(k)
  }
  addEventListener("keydown", key)
  return () => removeEventListener("keydown", key)
}
