import { dirOf, locale } from "@nawah/ui/i18n"
import { useRef } from "react"

/** The role around radios. On iOS a `radiogroup` is one thing to VoiceOver, and the radios in it can't be reached (One 3.11.1). */
export const RADIOS: "radiogroup" | "group" = process.env.ONE_PLATFORM === "ios" ? "group" : "radiogroup"

/**
 * The keyboard of a radio group drawn as buttons: one Tab stop, and the arrow keys move and pick (sideways ones in
 * the reading direction). Spread `radio(i)` on each option's button, inside `role={RADIOS}`.
 */
export const useRadios = <V extends string>(values: ReadonlyArray<V>, value: V | null, pick: (value: V) => void) => {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const at = value === null ? -1 : values.indexOf(value)
  return (i: number) => ({
    type: "button" as const,
    role: "radio" as const,
    "aria-checked": i === at,
    tabIndex: i === Math.max(at, 0) ? 0 : -1,
    ref: (el: HTMLButtonElement | null) => {
      refs.current[i] = el
    },
    onClick: () => pick(values[i]!),
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      const forward = dirOf(locale()) === "rtl" ? "ArrowLeft" : "ArrowRight"
      const back = forward === "ArrowLeft" ? "ArrowRight" : "ArrowLeft"
      const by = e.key === "ArrowDown" || e.key === forward ? 1 : e.key === "ArrowUp" || e.key === back ? -1 : 0
      if (by === 0) return
      e.preventDefault()
      const next = (i + by + values.length) % values.length
      refs.current[next]?.focus?.()
      pick(values[next]!)
    },
  })
}
