// A row that changes its shape in one step (an Approval that is answered becomes a line, a Bot's answer gets its end), in a
// list that stands at its end: what is over it is somewhere else at once. One's list has no movement for that, because it
// sees the rows before it has measured the new size. So they are drawn where they were, and take the way on the spring.
import { useValue } from "one/values"
import { createContext, useEffect, useState } from "react"
import { reducedMotion, snappy, spring } from "../../motion/index.ts"

/** From a row to its list: what is in it has just been drawn in another shape. */
export const ShapeCtx = createContext<(within: HTMLElement) => void>(() => {})

export const useGlide = () => {
  const by = useValue(0)
  const [gliding] = useState(() => new Set<HTMLElement>())
  useEffect(
    () =>
      by.subscribe(() => {
        const y = by.get()
        for (const el of gliding) el.style.transform = y === 0 ? "" : `translateY(${y}px)`
      }),
    [by, gliding],
  )
  /** `els` stand `px` lower (less than 0: higher) than a moment ago. */
  return (els: ReadonlyArray<HTMLElement>, px: number) => {
    if (px === 0 || reducedMotion()) return
    const speed = by.velocity()
    for (const el of els) {
      gliding.add(el)
      // The list cuts a row that changes its size, where it isn't drawn now (app.css).
      el.dataset["gliding"] = by.get() - px < 0 ? "up" : "down"
    }
    by.set(by.get() - px)
    for (const el of gliding) el.style.transform = `translateY(${by.get()}px)`
    void spring(by, 0, snappy, speed).then((there) => {
      if (!there) return
      for (const el of gliding) {
        el.style.transform = ""
        delete el.dataset["gliding"]
      }
      gliding.clear()
    })
  }
}
