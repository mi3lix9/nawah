// Dragging a bottom sheet down. Its top bar always takes the finger; its content does once it is scrolled to its top.
import { type GestureControl, type GestureEvent, Gestures, useGesture } from "one/gestures"
import type { Value } from "one/values"
import { useRef } from "react"

/** Let go past a third of its height, or flicked this fast (px/s), it closes. */
const FLICK = 600
export const closes = (moved: number, height: number, speed: number) =>
  speed > FLICK || (moved > height / 3 && speed > -FLICK / 2)

export const useDrag = (
  y: Value<number>,
  o: { readonly enabled: boolean; readonly height: () => number; readonly onRelease: (close: boolean, speed: number) => void },
) => {
  const live = useRef(o)
  live.current = o
  const drag = useRef({ on: false, from: 0, at: 0 })
  const scroll = useRef<ReturnType<GestureControl["scroll"]>>(null)

  const take = (e: GestureEvent) => {
    y.stopAnimation()
    drag.current = { on: true, from: y.get(), at: e.translation.y }
  }
  const follow = (e: GestureEvent) => y.set(Math.max(0, drag.current.from + e.translation.y - drag.current.at))
  const release = (e: GestureEvent, ok: boolean) => {
    scroll.current?.release()
    scroll.current = null
    if (!drag.current.on) return
    drag.current.on = false
    const speed = ok ? e.velocity.y : 0
    live.current.onRelease(ok && closes(y.get(), live.current.height(), speed), speed)
  }

  const bar = useGesture(
    Gestures.pan({
      enabled: o.enabled,
      activeOffsetY: [-6, 6],
      // A sheet still on its way stops under the finger, before it has moved.
      onBegin: take,
      onChange: follow,
      onFinalize: release,
    }),
  )
  const body = useGesture(
    Gestures.pan({
      enabled: o.enabled,
      activeOffsetY: [-9999, 8],
      failOffsetX: [-16, 16],
      simultaneousWith: [Gestures.scroll],
      onPointersBeforeStart: (_, control) => {
        scroll.current ??= control.scroll("y")
      },
      onChange: (e) => {
        if (!drag.current.on) {
          if (e.delta.y <= 0 || (scroll.current?.offset.y ?? 0) > 0) return
          scroll.current?.hold({ y: 0 })
          take(e)
        }
        follow(e)
        // Back up where it was: the rest of the move scrolls the content.
        if (y.get() === 0 && e.delta.y < 0) {
          drag.current.on = false
          scroll.current?.release()
        }
      },
      onFinalize: release,
    }),
  )
  return { bar, body }
}
