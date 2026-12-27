// Dragging a bottom sheet down. Its top bar always takes the finger; its content does once it is scrolled to its top.
import { type GestureControl, type GestureEvent, Gestures, useGesture } from "one/gestures"
import type { Value } from "one/values"
import { useRef, useState } from "react"
import { byMouse, speedometer, useDrag } from "../motion/index.ts"
import { closes } from "./closes.ts"

/** One's web recognizer compares a touch with the box from before it moved (see src/motion/drag.ts). */
const slop = process.env.ONE_PLATFORM === "web" ? { hitSlop: { left: 1e5, top: 1e5, right: 1e5, bottom: 1e5 } } : {}

export const useSheetDrag = (
  y: Value<number>,
  o: {
    readonly enabled: boolean
    readonly height: () => number
    readonly onRelease: (close: boolean, speed: number) => void
  },
) => {
  const live = useRef(o)
  live.current = o
  const down = (at: number) => Math.max(0, at)

  const bar = useGesture(
    useDrag({
      value: y,
      axis: "y",
      enabled: o.enabled,
      activeOffsetY: [-6, 6],
      limit: down,
      ignore: byMouse,
      // A touch that only stopped it on its way sends it on.
      onRelease: ({ at, velocity, dragged }) =>
        live.current.onRelease(dragged && closes(at, live.current.height(), velocity), velocity),
    }),
  )

  const pull = useRef({ on: false, from: 0 })
  const [speed] = useState(() => speedometer())
  const scroll = useRef<ReturnType<GestureControl["scroll"]>>(null)
  const take = (moved: number) => {
    y.stopAnimation()
    pull.current = { on: true, from: y.get() - moved }
  }
  const letGo = () => {
    pull.current.on = false
    scroll.current?.release()
  }
  const body = useGesture(
    Gestures.pan({
      ...slop,
      enabled: o.enabled,
      activeOffsetY: [-9999, 8],
      failOffsetX: [-16, 16],
      simultaneousWith: [Gestures.scroll],
      onPointersBeforeStart: (_, control) => {
        scroll.current ??= control.scroll("y")
      },
      // Still on its way: it stops under the finger, wherever that is.
      onBegin: (e) => {
        speed.start(e)
        if (y.velocity() !== 0 && !byMouse()) take(0)
      },
      onChange: (e: GestureEvent) => {
        speed.move(e)
        if (!pull.current.on) {
          // It starts with a delta of 0, and on a busy page that is all there is of a flick.
          if (byMouse() || e.delta.y < 0 || (scroll.current?.offset.y ?? 0) > 0) return
          take(e.translation.y - e.delta.y)
        }
        scroll.current?.hold({ y: 0 })
        y.set(down(pull.current.from + e.translation.y))
        // Back up where it was: the rest of the move scrolls the content.
        if (y.get() === 0 && e.delta.y < 0) letGo()
      },
      onFinalize: (e, ok) => {
        const pulled = pull.current.on
        letGo()
        scroll.current = null
        const fast = ok ? speed.release(e).y : 0
        if (pulled) live.current.onRelease(ok && closes(y.get(), live.current.height(), fast), fast)
      },
    }),
  )
  return { bar, body }
}
