import { useLayoutEffect, useRef, useState } from "react"
import { boxOf, reducedMotion } from "../../../motion/index.ts"
import { arriveFrom, useArrival } from "../message/useArrival.ts"
import { landing } from "./flight.ts"

/** Space between the last message and the composer. */
const GAP = 12

/** How a message I send comes: out of the composer of `place` it was written in, to where it stands. */
export const useLanding = (key: string, place: string) => {
  const arrival = useArrival(key, null)
  const [from] = useState(() => landing(place))
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!from || !ref.current || reducedMotion()) return
    // The list ends just above the composer, so the way up is about the composer's height. The list may still be on its
    // way to its end: where the bubble is now says nothing.
    arriveFrom(key, from.x - boxOf(ref.current).x, from.height + GAP)
  }, [])
  return { ref, ...arrival }
}
