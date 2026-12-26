import { useEffect, useState } from "react"
import { type Value, Values } from "one/values"
import { fadeOf, snappy, spring } from "../../../motion/index.ts"
import { atRest } from "./atRest.ts"

/** Rows that have come in already: scrolling back to one doesn't play it again. */
const arrived = new Set<string>()
/** The ones on their way in, by row. The server's copy of my message takes the place of the one I sent in the middle of its
 *  movement, and goes on with it. */
const coming = new Map<string, Value<number>>()
/** Older than this when it is drawn, it was there before me. */
const FRESH = 2000

/** A new message grows out of its own side as it comes. `key` is its row's; `at` its time, null for one just sent. */
export const useArrival = (key: string, at: number | null) => {
  const [grow] = useState(() => {
    const now = coming.get(key)
    if (now) return now
    const isNew = !arrived.has(key) && (at === null || Date.now() - at < FRESH)
    const value = Values.value(isNew ? 0.8 : 1)
    if (isNew) coming.set(key, value)
    return value
  })
  const [moving, setMoving] = useState(() => coming.has(key))
  useEffect(() => {
    if (!moving) return
    if (!arrived.has(key)) {
      arrived.add(key)
      void spring(grow, 1, snappy).then(() => coming.delete(key))
    }
    // It may have been started by the row this one replaces, so it is asked, not awaited.
    const timer = setInterval(() => {
      if (coming.has(key)) return
      clearInterval(timer)
      setMoving(false)
    }, 100)
    return () => clearInterval(timer)
  }, [])
  return { motion: { scale: grow, opacity: fadeOf(grow) }, still: !moving && atRest }
}
