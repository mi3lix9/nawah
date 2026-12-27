import { type Gesture, Gestures } from "one/gestures"
import { useState } from "react"
import { type Drag, dragHandlers } from "./dragHandlers.ts"

/** One's web recognizer compares a touch with the element's box from before it moved, so it would miss an element caught
 *  in flight. The browser has already found the element under the finger there, so any distance is fine. Native tests the
 *  box as drawn, where this would steal touches. */
const ANYWHERE = { left: 1e5, top: 1e5, right: 1e5, bottom: 1e5 }
const WEB = process.env.ONE_PLATFORM === "web"

/**
 * A pan that moves a value: a touch stops the value where it is, the value follows the finger 1:1 from there, and
 * `onRelease` gets the finger's speed. Pass it to `useGesture`, alone or combined with others:
 *
 *     const x = useValue(0)
 *     const drag = useDrag({ value: x, axis: "x", onRelease: ({ velocity }) => void spring(x, 0, snappy, velocity) })
 *     const ref = useGesture(drag)
 *
 * It keeps working under reduced motion: following a finger is not an animation.
 */
export const useDrag = (options: Drag): Gesture => {
  // One set of handlers for the component's life: a render in the middle of a drag must not lose where it started.
  const [held] = useState(() => {
    const latest = { current: options }
    return { latest, handlers: dragHandlers(() => latest.current) }
  })
  held.latest.current = options
  const {
    value: _value,
    axis: _axis,
    limit: _limit,
    onMove: _onMove,
    onCatch: _onCatch,
    ignore: _ignore,
    onRelease: _onRelease,
    ...pan
  } = options
  return Gestures.pan({ ...pan, ...(WEB && { hitSlop: ANYWHERE }), ...held.handlers })
}
