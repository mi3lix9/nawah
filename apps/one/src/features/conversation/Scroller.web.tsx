// The message list's scroll area on the web: column-reverse keeps the newest message in view as more arrive. The
// wrapper holds the day that floats over the list while it scrolls, outside the list's fade mask.
import { sameDay } from "@nawah/client"
import { Fragment, type ReactNode, useLayoutEffect, useRef } from "react"
import { cn } from "../../ui/index.ts"
import { DayFloat, useFloatingDay } from "./DayFloat.tsx"
import type { Row } from "./MessageList.tsx"

/** The day of the topmost message under the floating chip: the last day mark at or above its bottom edge. */
const topDay = (list: HTMLElement, chip: HTMLElement | null) => {
  const line = (chip?.getBoundingClientRect().bottom ?? list.getBoundingClientRect().top) + 8
  let at: string | undefined
  for (const mark of list.querySelectorAll<HTMLElement>("[data-day]")) {
    if (at !== undefined && mark.getBoundingClientRect().top > line) break
    at = mark.dataset.day
  }
  return at === undefined ? undefined : Number(at)
}

export const Scroller = (o: {
  rows: ReadonlyArray<Row>
  /** Over the wallpaper (glass) or plain (the thread side panel). */
  glass: boolean
  label: string
  /** Inside the scroll area, above the rows (a thread's root). */
  head?: ReactNode
  empty?: ReactNode
  className?: string
  listClassName?: string
  /** Near the top: load an older page. */
  onTop?: () => void
  /**
   * When this changes (the top bar swapped for the selection bar), keep the scroll where it was: the swap leaves the
   * list without its top-bar spacer for a moment, and Chrome clamps the scroll to the shorter range.
   */
  keepScrollOn?: unknown
}) => {
  const ref = useRef<HTMLDivElement>(null)
  const chip = useRef<HTMLDivElement>(null)
  const at = useRef(0)
  const day = useFloatingDay()
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = at.current
  }, [o.keepScrollOn])
  // An invisible mark before each day's first row: what the floating day reads.
  let previous: number | undefined
  return (
    <div className={cn(o.glass && "glass-scroll", "relative flex min-h-0 flex-1 flex-col", o.className)}>
      <div
        ref={ref}
        data-wallpaper={o.glass ? "" : undefined}
        className={cn(o.glass && "glass-scroll-body", "flex min-h-0 flex-1 flex-col-reverse overflow-y-auto")}
        onScroll={(e) => {
          const el = e.currentTarget
          // A restore after the bar swap isn't the person scrolling.
          if (el.scrollTop !== at.current) day.show(topDay(el, chip.current))
          at.current = el.scrollTop
          // column-reverse: scrollTop is 0 at the bottom and negative going up.
          if (o.onTop && el.scrollHeight - el.clientHeight + el.scrollTop < 200) o.onTop()
        }}
      >
        <div className={o.listClassName}>
          {o.head}
          <ol aria-label={o.label}>
            {o.empty}
            {o.rows.map((r) => {
              const mark = r.at !== undefined && (previous === undefined || !sameDay(previous, r.at))
              if (r.at !== undefined) previous = r.at
              return (
                <Fragment key={r.key}>
                  {mark ? <li aria-hidden data-day={r.at} className="h-0" /> : null}
                  {r.node}
                </Fragment>
              )
            })}
          </ol>
        </div>
      </div>
      <DayFloat ref={chip} label={day.label} shown={day.shown} />
    </div>
  )
}
