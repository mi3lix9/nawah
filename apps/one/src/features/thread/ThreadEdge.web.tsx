// The thread panel's resize edge (web): drag it, or focus it and use the arrow keys. Port of StartedThreadDrag,
// DraggedThreadEdge and NudgedThreadEdge (apps/web/src/app/App.ts).
import { useState } from "react"
import { dir } from "../../app/appearance.ts"
import { besideMain } from "../../app/panes"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { cn } from "../../ui/index.ts"

/** At least 320 px, at most what leaves the main pane 360 px beside the panes shown before it. */
export const fitThreadWidth = (width: number) =>
  Math.round(Math.max(320, Math.min(width, innerWidth - besideMain() - 360)))

export const ThreadEdge = ({ width }: { width: number }) => {
  const [drag, setDrag] = useState<{ x: number; width: number } | null>(null)
  // The panel sits at the inline end: in RTL it is on the left, so x and the arrow keys mirror.
  const x = (clientX: number) => (dir === "rtl" ? innerWidth - clientX : clientX)
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t("resizeThread")}
      aria-valuenow={width}
      aria-valuemin={320}
      className={cn(
        "absolute inset-y-0 -inset-s-1 z-10 w-2 cursor-col-resize hover:bg-[var(--accent-soft)] max-md:hidden",
        drag && "bg-[var(--accent-soft)]",
      )}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        setDrag({ x: x(e.clientX), width })
      }}
      onPointerMove={(e) => drag && setUi({ threadWidth: fitThreadWidth(drag.width + drag.x - x(e.clientX)) })}
      onPointerUp={() => setDrag(null)}
      onKeyDown={(k) => {
        if (k.key !== "ArrowLeft" && k.key !== "ArrowRight") return
        const next = fitThreadWidth(width + ((k.key === "ArrowLeft") === (dir === "ltr") ? 20 : -20))
        // At the cap nothing moves: keep the remembered (wider) width.
        if (next !== width) setUi({ threadWidth: next })
      }}
    />
  )
}
