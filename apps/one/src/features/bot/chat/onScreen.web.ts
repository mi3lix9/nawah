// Whether the element with this id is in view, and the way into it for the keyboard.
import { useEffect, useState } from "react"

export const useOnScreen = (id: string | null, _here: boolean): boolean => {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (id === null) return setOn(false)
    let seen: Element | null = null
    // Enough of it, or, when it is taller than a low window, enough of the window.
    const watch = new IntersectionObserver(
      (all) => {
        const { intersectionRatio, intersectionRect, rootBounds } = all.at(-1)!
        setOn(intersectionRatio >= 0.4 || intersectionRect.height >= (rootBounds?.height ?? Infinity) * 0.4)
      },
      { rootMargin: "-90px 0px -110px 0px", threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5] },
    )
    // The card arrives, and is drawn again, with the messages around it.
    const look = () => {
      const el = document.getElementById(id)
      if (el === seen) return
      if (seen) watch.unobserve(seen)
      seen = el
      if (el) watch.observe(el)
      else setOn(false)
    }
    look()
    const timer = setInterval(look, 400)
    return () => {
      clearInterval(timer)
      watch.disconnect()
    }
  }, [id])
  return on
}

export const focusIn = (id: string) =>
  document.getElementById(id)?.querySelector<HTMLElement>("button, input")?.focus({ preventScroll: true })
