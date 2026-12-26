// A photo that opens from its bubble, a card that grows into a page. `One.Zoom` and view transitions do nothing on
// Android, so a copy flies between the two measured boxes, above the app.
import { smooth, type Spring } from "@nawah/ui/tokens"
import { useValue } from "one/values"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { Layer } from "../ui/Layer.tsx"
import { type Box, flight } from "./box.ts"
import { fadeOf, spring } from "./spring.ts"

/**
 * Draws `children`, a copy that fills its box, flying from `from` to `to`; hide the two real elements meanwhile. Change
 * `to` to turn it around in flight: it keeps its speed. `onDone` runs once it has landed; then show the real element and
 * take this away. The copy is scaled, so two boxes of different proportions stretch it. Reduced motion: it fades in at
 * `to`.
 */
export const SharedElement = ({
  from,
  to,
  token = smooth,
  onDone,
  children,
}: {
  from: Box
  to: Box
  token?: Spring
  onDone: () => void
  children: ReactNode
}) => {
  // Laid out once, at the first `to`, where it is sharp; everything after that is a transform.
  const [over] = useState(to)
  const [start] = useState(() => flight(from, over))
  const x = useValue(start.x)
  const y = useValue(start.y)
  const scaleX = useValue(start.scaleX)
  const scaleY = useValue(start.scaleY)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    let live = true
    const end = flight(to, over)
    void Promise.all([
      spring(x, end.x, token),
      spring(y, end.y, token),
      spring(scaleX, end.scaleX, token),
      spring(scaleY, end.scaleY, token),
    ]).then((landed) => {
      if (live && landed.every(Boolean)) done.current()
    })
    return () => {
      live = false
    }
  }, [to.x, to.y, to.width, to.height])
  return (
    <Layer>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed overflow-hidden"
        style={{ left: over.x, top: over.y, width: over.width, height: over.height, transformOrigin: "0 0" }}
        motion={{ translateX: x, translateY: y, scaleX, scaleY, opacity: fadeOf(x) }}
      >
        {children}
      </div>
    </Layer>
  )
}
