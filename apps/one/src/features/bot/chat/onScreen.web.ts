// Whether the element with this id is in view, and the way into it for the keyboard.
import { useEffect, useState } from "react"

export const useOnScreen = (id: string | null, _here: boolean): boolean => {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (id === null) return setOn(false)
    let seen: Element | null = null
    const watch = new IntersectionObserver((all) => setOn(all.at(-1)!.isIntersecting), {
      rootMargin: "-90px 0px -110px 0px",
      threshold: 0.4,
    })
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
