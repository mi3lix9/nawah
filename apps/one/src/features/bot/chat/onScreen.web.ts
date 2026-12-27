// Whether the element with this id is in view, and the way into it for the keyboard.
import { useEffect, useState } from "react"

/** Enough of it to be read: this much of it or, when it is taller than a low window, of the window. */
const ENOUGH = 0.4
/** The line that says it is away moves the messages by its own height when it goes: less than this isn't away yet. */
const LINE = 60
/** What comes in rises from under the message box, and is drawn a moment after it is known. */
const SETTLE = 400

/** `here`: its place is the open one, or isn't known. A card that has just come there isn't away before it had the time to arrive. */
export const useOnScreen = (id: string | null, here: boolean, _known: boolean): boolean => {
  const [on, setOn] = useState(true)
  useEffect(() => {
    if (id === null || !here) return setOn(true)
    let seen: Element | null = null
    let now = true
    let leaving: ReturnType<typeof setTimeout> | undefined
    const say = (is: boolean) => {
      now = is
      clearTimeout(leaving)
      leaving = undefined
      if (is) setOn(true)
      else leaving = setTimeout(() => setOn(false), SETTLE)
    }
    const watch = new IntersectionObserver(
      (all) => {
        const { boundingClientRect: el, intersectionRect, rootBounds } = all.at(-1)!
        const enough = Math.min(el.height, rootBounds?.height ?? Infinity) * ENOUGH
        const is = intersectionRect.height >= (now ? Math.min(enough, Math.max(1, enough - LINE)) : enough)
        if (is !== now) say(is)
      },
      { rootMargin: "-90px 0px -110px 0px", threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
    )
    // The card arrives, and is drawn again, with the messages around it.
    const look = () => {
      const el = document.getElementById(id)
      if (el === seen && (el !== null || leaving !== undefined || !now)) return
      if (seen) watch.unobserve(seen)
      seen = el
      if (el) watch.observe(el)
      else say(false)
    }
    look()
    const timer = setInterval(look, SETTLE)
    return () => {
      clearInterval(timer)
      clearTimeout(leaving)
      watch.disconnect()
    }
  }, [id, here])
  return here && on
}

export const focusIn = (id: string) =>
  document.getElementById(id)?.querySelector<HTMLElement>("button, input")?.focus({ preventScroll: true })
