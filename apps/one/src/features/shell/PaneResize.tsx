// The gap beside a pane sets its width: drag it, or focus it and use the arrow keys, Home and End.
import { Gestures, useGesture } from "one/gestures"
import { useRef, useState } from "react"
import { dir } from "../../app/appearance.ts"
import { capture } from "../../app/capture.ts"
import { EDGE } from "../../app/layout.ts"

const STEP = 20
/** On the web One remembers where an element was until its size changes (3.11.1), and this one only moves: after a key
 *  or the list closing, a press would count as beside it. The browser has already said that it is on it. */
const ANYWHERE = process.env.ONE_PLATFORM === "web" ? { hitSlop: { left: 9999, right: 9999 } } : {}

export const PaneResize = ({
  pane,
  label,
  width,
  min,
  max,
  onResize,
}: {
  /** The list grows toward the end, the side pane toward the start. */
  pane: "list" | "side"
  label: string
  width: number
  min: number
  max: number
  onResize: (width: number) => void
}) => {
  /** Where the finger came down, and the width then. The gesture's own way would leave out its first step. */
  const from = useRef({ x: 0, width })
  const [on, setOn] = useState(false)
  /** 1 where the pane grows to the right. */
  const grows = (pane === "list") === (dir === "ltr") ? 1 : -1
  const resize = (to: number) => onResize(Math.round(Math.min(max, Math.max(min, to))))
  const ref = useGesture(
    Gestures.pan({
      activeOffsetX: [-1, 1],
      ...ANYWHERE,
      onBegin: (e) => {
        from.current = { x: e.windowX, width }
      },
      onStart: () => setOn(true),
      onChange: (e) => resize(from.current.width + (e.windowX - from.current.x) * grows),
      onFinalize: () => setOn(false),
    }),
  )
  return (
    <div
      ref={ref}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      data-on={on ? "" : undefined}
      className="pane-resize absolute inset-y-4 cursor-col-resize rounded-pill"
      style={{ [pane === "list" ? "insetInlineStart" : "insetInlineEnd"]: EDGE + width, width: EDGE }}
      onPointerDown={capture}
      onKeyDown={(e) => {
        const to: Partial<Record<string, number>> = {
          ArrowRight: width + STEP * grows,
          ArrowLeft: width - STEP * grows,
          Home: min,
          End: max,
        }
        const next = to[e.key]
        if (next === undefined) return
        e.preventDefault()
        resize(next)
      }}
    />
  )
}
