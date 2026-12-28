// The logic of `useDrag`, without One's recognizer, so tests can drive it.
import type { GestureEvent, Gestures } from "one/gestures"
import type { Value } from "one/values"
import { speedometer } from "./speed.ts"

export interface DragRelease {
  /** Where the value is. */
  readonly at: number
  /** The finger's speed in units per second: hand it to `spring`. 0 when the touch never became a drag. */
  readonly velocity: number
  /** False: a touch only stopped the moving value, or the system took the gesture away. Send it back to rest. */
  readonly dragged: boolean
}

type PanOptions = NonNullable<Parameters<typeof Gestures.pan>[0]>

export interface Drag extends Pick<
  PanOptions,
  "enabled" | "hitSlop" | "minDist" | "activeOffsetX" | "activeOffsetY" | "failOffsetX" | "failOffsetY"
> {
  readonly value: Value<number>
  readonly axis: "x" | "y"
  /** True leaves this press alone: a mouse that selects text. */
  readonly ignore?: () => boolean
  /** Where the value may go for where the finger is: an end, or resistance past one. Default: anywhere. */
  readonly limit?: (at: number) => number
  readonly onMove?: (at: number, event: GestureEvent) => void
  /** A touch has stopped the value in flight. */
  readonly onCatch?: () => void
  /** Always called once after the value was dragged or stopped in flight. Start the spring here. */
  readonly onRelease: (release: DragRelease, event: GestureEvent) => void
}

/** The pan's callbacks. They set the value themselves: bound through `outputs`, a value that is springing ignores the
 *  finger on the web. */
export const dragHandlers = (options: () => Drag, now?: () => number, late?: number) => {
  let from = 0
  /** How far the finger went before the pan took the touch; left out, so the value doesn't jump by it. */
  let slop = 0
  let caught = false
  let dragging = false
  let ignored = false
  const speed = speedometer(now, late)
  return {
    onBegin: (e: GestureEvent) => {
      const { value, ignore, onCatch } = options()
      ignored = ignore?.() === true
      if (ignored) return
      speed.start(e)
      caught = value.velocity() !== 0
      dragging = false
      value.stopAnimation()
      from = value.get()
      if (caught) onCatch?.()
    },
    onStart: (e: GestureEvent) => {
      if (ignored) return
      dragging = true
      slop = e.translation[options().axis]
    },
    onChange: (e: GestureEvent) => {
      if (ignored) return
      const { value, axis, limit, onMove } = options()
      speed.move(e)
      const to = from + e.translation[axis] - slop
      const at = limit ? limit(to) : to
      value.set(at)
      onMove?.(at, e)
    },
    onFinalize: (e: GestureEvent, success: boolean) => {
      if (!dragging && !caught) return
      const { value, axis, onRelease } = options()
      const dragged = dragging && success
      caught = dragging = false
      onRelease({ at: value.get(), velocity: dragged ? speed.release(e)[axis] : 0, dragged }, e)
    },
  }
}
