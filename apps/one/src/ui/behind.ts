// Native: what is open, so that everything under the top one can be `inert`. It hides it from the screen reader; the
// scrim takes the taps. `UI.Focus.Scope` moves the focus in, keeps it and gives it back. (Web: behind.web.ts.)
import { useSyncExternalStore } from "react"

const open: Array<unknown> = []
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f))
const changed = () => listeners.forEach((f) => f())

export const enter = (box: unknown, _opener?: unknown, _had?: unknown): (() => void) => {
  open.push(box)
  changed()
  return () => {
    open.splice(open.lastIndexOf(box), 1)
    changed()
  }
}

/** Something is open over it: over the page, or over the overlay whose `box` this is. */
export const useCovered = (box?: { readonly current: unknown }): boolean =>
  useSyncExternalStore(subscribe, () => open.length > 0 && open.at(-1) !== box?.current)

export const focused = (): unknown => null
