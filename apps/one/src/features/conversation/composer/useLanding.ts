import { useLayoutEffect, useRef, useState } from "react"
import { useDerive, useValue } from "one/values"
import { boxOf, fadeOf, smooth, spring } from "../../../motion/index.ts"
import { useArrival } from "../message/useArrival.ts"
import { landing } from "./flight.ts"

/** Space between the last message and the composer. */
const GAP = 12

/** How a message I send comes: out of the composer of `place` it was written in, to where it stands. */
export const useLanding = (key: string, place: string) => {
  const arrival = useArrival(key, null)
  const [from] = useState(() => landing(place))
  const x = useValue(0)
  const y = useValue(0)
  const alpha = useDerive(() => fadeOf(y).get(), [])
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!from || !ref.current) return
    // The list ends just above the composer, so the way up is about the composer's height. The list may still be on its
    // way to its end: where the bubble is now says nothing.
    x.set(from.x - boxOf(ref.current).x)
    y.set(from.height + GAP)
    void spring(x, 0, smooth)
    void spring(y, 0, smooth)
  }, [])
  return { ref, motion: from ? { translateX: x, translateY: y, opacity: alpha } : arrival }
}
