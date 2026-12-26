import { useEffect, useState } from "react"
import { useValue } from "one/values"
import { atRest } from "./atRest.ts"
import { fadeOf, snappy, spring } from "../../../motion/index.ts"

/** Rows that have come in already: scrolling back to one doesn't play it again. */
const arrived = new Set<string>()
/** Older than this when it is drawn, it was there before me. */
const FRESH = 2000

/** A new message grows out of its own side as it comes. `key` is the row's, so the one I send stays the same row when the
 *  server has it. */
export const useArrival = (key: string, at: number | null) => {
  const [isNew, setNew] = useState(() => !arrived.has(key) && (at === null || Date.now() - at < FRESH))
  const grow = useValue(isNew ? 0.8 : 1)
  useEffect(() => {
    arrived.add(key)
    if (isNew) void spring(grow, 1, snappy).then((rested) => rested && setNew(false))
  }, [])
  return { motion: { scale: grow, opacity: fadeOf(grow) }, still: !isNew && atRest }
}
