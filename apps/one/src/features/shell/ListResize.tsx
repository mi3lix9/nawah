// The gap between the list and the conversation: drag it, or focus it and use the arrow keys, Home and End.
import { Gestures, useGesture } from "one/gestures"
import { useRef, useState } from "react"
import { dir } from "../../app/appearance.ts"
import { EDGE, MAX_LIST, MIN_LIST } from "../../app/layout.ts"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"

const STEP = 20
const TOWARD_END = dir === "rtl" ? "ArrowLeft" : "ArrowRight"

const resize = (width: number) => setUi({ listWidth: Math.round(Math.min(MAX_LIST, Math.max(MIN_LIST, width))) })

export const ListResize = ({ width }: { width: number }) => {
  const from = useRef(width)
  const [on, setOn] = useState(false)
  const ref = useGesture(
    Gestures.pan({
      activeOffsetX: [-1, 1],
      onStart: () => {
        from.current = width
        setOn(true)
      },
      onChange: (e) => resize(from.current + (dir === "rtl" ? -e.translation.x : e.translation.x)),
      onFinalize: () => setOn(false),
    }),
  )
  return (
    <div
      ref={ref}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t("resizeList")}
      aria-valuenow={width}
      aria-valuemin={MIN_LIST}
      aria-valuemax={MAX_LIST}
      data-on={on ? "" : undefined}
      className="pane-resize absolute inset-y-4 cursor-col-resize rounded-pill"
      style={{ insetInlineStart: EDGE + width, width: EDGE }}
      onKeyDown={(e) => {
        const to =
          e.key === "ArrowLeft" || e.key === "ArrowRight"
            ? width + (e.key === TOWARD_END ? STEP : -STEP)
            : e.key === "Home"
              ? MIN_LIST
              : e.key === "End"
                ? MAX_LIST
                : null
        if (to === null) return
        e.preventDefault()
        resize(to)
      }}
    />
  )
}
