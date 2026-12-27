// The gap beside a pane sets its width: drag it, or focus it and use the arrow keys, Home and End. A press on it offers
// three widths, for who can't drag.
import { Gestures, useGesture } from "one/gestures"
import { useRef, useState } from "react"
import { useRefs } from "../../motion/index.ts"
import { dir } from "../../app/appearance.ts"
import { capture } from "../../app/capture.ts"
import { EDGE } from "../../app/layout.ts"
import { t } from "../../i18n.ts"
import { Segmented, Sheet } from "../../ui/index.ts"

const STEP = 20
const NORMAL_LIST = 350
const NORMAL_SIDE = 360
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
  const [picking, setPicking] = useState(false)
  /** When a drag ended: the click that ends it asks for nothing. */
  const dragged = useRef(0)
  const box = useRef<HTMLDivElement | null>(null)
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
      onFinalize: () => {
        if (on) dragged.current = Date.now()
        setOn(false)
      },
    }),
  )
  const both = useRefs(box, ref)
  const widths = [
    ["narrow", min],
    ["normal", Math.min(max, Math.max(min, pane === "list" ? NORMAL_LIST : NORMAL_SIDE))],
    ["wide", max],
  ] as const
  return (
    <>
      <div
        ref={both}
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
        onClick={() => {
          if (Date.now() - dragged.current > 200) setPicking(true)
        }}
        onKeyDown={(e) => {
          const to: Partial<Record<string, number>> = {
            ArrowRight: width + STEP * grows,
            ArrowLeft: width - STEP * grows,
            Home: min,
            End: max,
          }
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            return setPicking(true)
          }
          const next = to[e.key]
          if (next === undefined) return
          e.preventDefault()
          resize(next)
        }}
      >
        <span
          aria-hidden="true"
          className="pane-grip absolute top-1/2 start-1/2 h-11 w-1 -translate-1/2 rounded-pill rtl:translate-x-1/2"
        />
      </div>
      <Sheet open={picking} onCancel={() => setPicking(false)} label={label} title={label} anchor={box}>
        <div className="shrink-0 p-3 pt-0">
          <Segmented
            label={label}
            value={(widths.find(([, w]) => w === width)?.[0] ?? "") as (typeof widths)[number][0]}
            options={widths.map(([value]) => ({ value, label: t(`list.width.${value}`) }))}
            onPick={(v) => resize(widths.find(([x]) => x === v)![1])}
          />
        </div>
      </Sheet>
    </>
  )
}
