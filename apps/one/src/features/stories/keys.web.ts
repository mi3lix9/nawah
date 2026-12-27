// The keyboard in the Story viewer: left and right between Stories, up and down between people, Space to pause.
import type { StoryKey } from "./keys.ts"

const keyOf = (key: string, rtl: boolean): StoryKey | null => {
  switch (key) {
    case "ArrowRight":
      return rtl ? "prev" : "next"
    case "ArrowLeft":
      return rtl ? "next" : "prev"
    case "ArrowDown":
      return "nextOwner"
    case "ArrowUp":
      return "prevOwner"
    case " ":
      return "pause"
    default:
      return null
  }
}

export const bindStoryKeys = (rtl: boolean, on: (k: StoryKey) => void) => {
  const down = (e: KeyboardEvent) => {
    const at = e.target instanceof HTMLElement ? e.target : null
    if (at?.closest("input, textarea") || e.metaKey || e.ctrlKey || e.altKey) return
    const k = keyOf(e.key, rtl)
    // Space on a button presses that button.
    if (!k || (k === "pause" && at?.closest("button, a"))) return
    e.preventDefault()
    on(k)
  }
  // On the way down: an overlay keeps its keys from the page under it (ui/LayerBox.tsx).
  addEventListener("keydown", down, true)
  return () => removeEventListener("keydown", down, true)
}
