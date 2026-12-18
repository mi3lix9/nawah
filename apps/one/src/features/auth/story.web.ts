// Browser-only parts of the welcome story: the system's reduced-motion setting and its keys.
import { dirOf, locale } from "@nawah/ui/i18n"
import { useEffect, useSyncExternalStore } from "react"

const query = matchMedia("(prefers-reduced-motion: reduce)")
const subscribe = (l: () => void) => (query.addEventListener("change", l), () => query.removeEventListener("change", l))

/** prefers-reduced-motion: no fill, no auto-advance, no celebration. */
export const useReducedMotion = () => useSyncExternalStore(subscribe, () => query.matches)

/** ← / → move the story (mirrored in Arabic), Space pauses it. Not while typing. */
export const useStoryKeys = (on: boolean, move: (by: number) => void, togglePause: () => void) =>
  useEffect(() => {
    if (!on) return
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (e.metaKey || e.ctrlKey || e.altKey || el?.closest("input, textarea, [contenteditable]")) return
      const rtl = dirOf(locale()) === "rtl"
      if (e.key === "ArrowLeft") move(rtl ? 1 : -1)
      else if (e.key === "ArrowRight") move(rtl ? -1 : 1)
      else if (e.key === " ") togglePause()
      else return
      e.preventDefault()
    }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [on, move, togglePause])

/** Escape calls `f` (ends the celebration). */
export const useEscape = (f: () => void) =>
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && f()
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [f])
