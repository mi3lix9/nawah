import { useEffect, useState } from "react"
import { type Value, Values } from "one/values"
import { fadeMs } from "@nawah/ui/tokens"
import { fadeOf, reducedMotion, smooth, snappy, spring } from "../../../motion/index.ts"
import { atRest } from "../../../motion/atRest.ts"

/** Rows that have come in already: scrolling back to one doesn't play it again. */
const arrived = new Set<string>()
/** The ones on their way in, by row. The server's copy of my message takes the place of the one I sent in the middle of its
 *  movement, and goes on with it. */
const coming = new Map<string, Coming>()
interface Coming {
  readonly grow: Value<number>
  /** From where it was written, for one I send. */
  readonly x: Value<number>
  readonly y: Value<number>
}
/** How small one starts. */
export const SMALL = 0.8
/** Older than this when it is drawn, it was there before me. */
const FRESH = 2000

/** A new message grows out of its own side as it comes. `key` is its row's; `at` its time, null for one just sent. */
export const useArrival = (key: string, at: number | null) => {
  const [now] = useState(() => {
    const under = coming.get(key)
    if (under) return under
    const isNew = !arrived.has(key) && (at === null || Date.now() - at < FRESH)
    const value = { grow: Values.value(isNew ? SMALL : 1), x: Values.value(0), y: Values.value(0) }
    if (isNew) coming.set(key, value)
    return value
  })
  const [moving, setMoving] = useState(() => coming.has(key))
  useEffect(() => {
    if (!moving) return
    if (!arrived.has(key)) {
      arrived.add(key)
      const { grow, x, y } = now
      void Promise.all([spring(grow, 1, snappy), spring(x, 0, smooth), spring(y, 0, smooth)]).then(async () => {
        // Under reduced motion it has jumped, and fades in where it is: also in the row that takes its place.
        if (reducedMotion()) await new Promise<void>((faded) => setTimeout(() => faded(), fadeMs))
        coming.delete(key)
      })
    }
    // It may have been started by the row this one replaces, so it is asked, not awaited.
    const timer = setInterval(() => {
      if (coming.has(key)) return
      clearInterval(timer)
      setMoving(false)
    }, 100)
    return () => clearInterval(timer)
  }, [])
  return {
    motion: { translateX: now.x, translateY: now.y, scale: now.grow, opacity: fadeOf(now.grow) },
    still: !moving && atRest,
    /** On the same element: its row cuts nothing off while it comes from outside it (app.css). */
    data: moving ? { "data-arriving": "" } : {},
  }
}

/** The message of row `key` starts this far from its place, at its own size: before its first effect. */
export const arriveFrom = (key: string, x: number, y: number) => {
  const now = coming.get(key)
  if (!now) return
  now.grow.set(1)
  now.x.set(x)
  now.y.set(y)
}
