// The message list's scroll area on the web: column-reverse keeps the newest message in view as more arrive.
import { Fragment, type ReactNode } from "react"
import { cn } from "../../ui/index.ts"
import type { Row } from "./MessageList.tsx"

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
}) => (
  <div
    data-wallpaper={o.glass ? "" : undefined}
    className={cn(o.glass && "glass-scroll", "flex min-h-0 flex-1 flex-col-reverse overflow-y-auto", o.className)}
    onScroll={
      o.onTop &&
      ((e) => {
        const el = e.currentTarget
        // column-reverse: scrollTop is 0 at the bottom and negative going up.
        if (el.scrollHeight - el.clientHeight + el.scrollTop < 200) o.onTop?.()
      })
    }
  >
    <div className={o.listClassName}>
      {o.head}
      <ol aria-label={o.label}>
        {o.empty}
        {o.rows.map((r) => (
          <Fragment key={r.key}>{r.node}</Fragment>
        ))}
      </ol>
    </div>
  </div>
)
