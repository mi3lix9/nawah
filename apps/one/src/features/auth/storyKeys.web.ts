// The welcome's keys in the browser: ← and → move (mirrored in Arabic), Space pauses unless a button has the focus.
import { dirOf, locale } from "@nawah/ui/i18n"
import { useEffect, useRef } from "react"

export const useStoryKeys = (move: (by: number) => void, togglePause: () => void) => {
  const now = useRef({ move, togglePause })
  now.current = { move, togglePause }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (e.metaKey || e.ctrlKey || e.altKey || el?.closest("input, textarea, [contenteditable], [role=dialog]")) return
      const end = dirOf(locale()) === "rtl" ? "ArrowLeft" : "ArrowRight"
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") now.current.move(e.key === end ? 1 : -1)
      else if (e.key === " " && !el?.closest("button, a")) now.current.togglePause()
      else return
      e.preventDefault()
    }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [])
}
