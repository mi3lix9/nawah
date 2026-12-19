// The message list's scroll area on Android/iOS: one/ui's VirtualList, starting at the end and following it, with the
// day floating over it while it scrolls.
import * as UI from "one/ui"
import { type ReactNode, useRef } from "react"
import { cn } from "../../ui/index.ts"
import { DayFloat, useFloatingDay } from "./DayFloat.tsx"
import type { Row } from "./MessageList.tsx"

export const Scroller = (o: {
  rows: ReadonlyArray<Row>
  glass: boolean
  label: string
  head?: ReactNode
  empty?: ReactNode
  className?: string
  listClassName?: string
  onTop?: () => void
  /** Web only (Scroller.web.tsx). */
  keepScrollOn?: unknown
}) => {
  // Each row's top in the list, by key: rows shift when older ones load, and their frames come again.
  const tops = useRef(new Map<string, number>())
  const day = useFloatingDay()
  // The topmost message under the chip: the last measured row starting above it.
  const topAt = (offset: number) => {
    let at: number | undefined
    for (const r of o.rows) {
      const y = tops.current.get(r.key)
      if (y === undefined || r.at === undefined) continue
      if (at !== undefined && y > offset + 40) break
      at = r.at
    }
    return at
  }
  return (
    <div aria-label={o.label} className={cn("relative flex min-h-0 flex-1 flex-col", o.className)}>
      <UI.VirtualList
        items={o.rows}
        itemKey={(r) => r.key}
        renderItem={(r) => r.node}
        estimatedRowHeight={72}
        overscan={6}
        followEnd
        header={<div className={o.listClassName}>{o.head}</div>}
        empty={o.empty}
        keyboardDismissMode="interactive"
        style={{ flex: 1 }}
        onRowFrame={(i, frame) => {
          const r = o.rows[i]
          if (r) tops.current.set(r.key, frame.y)
        }}
        onScrollOffsetChange={(offset) => day.show(topAt(offset))}
        {...(o.onTop ? { onStartReached: o.onTop } : {})}
      />
      <DayFloat label={day.label} shown={day.shown} />
    </div>
  )
}
