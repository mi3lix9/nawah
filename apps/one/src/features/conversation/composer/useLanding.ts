import { useLayoutEffect, useRef, useState } from "react"
import { dir } from "../../../app/appearance.ts"
import { boxOf, reducedMotion } from "../../../motion/index.ts"
import { arriveFrom, SMALL, useArrival } from "../message/useArrival.ts"
import { landing } from "./flight.ts"

/** From the pill's edge to its text, past the ＋. */
const TEXT = 36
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
    const now = boxOf(ref.current)
    // It is drawn small, held by its bottom right corner: the text of both starts at the same edge.
    const x =
      dir === "rtl"
        ? from.x + from.width - TEXT - (now.x + now.width)
        : from.x + TEXT - (now.x + now.width - now.width / SMALL)
    arriveFrom(key, x, from.height + GAP)
  }, [])
  return { ref, ...arrival }
}
