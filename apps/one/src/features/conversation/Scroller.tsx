// The message list's scroll area on Android/iOS: one/ui's VirtualList, starting at the end and following it, with the
// day floating over it while it scrolls.
import * as UI from "one/ui"
import { type ReactNode, useEffect, useRef } from "react"
import { cn } from "../../ui/index.ts"
import { DayFloat, useFloatingDay } from "./DayFloat.tsx"
import type { Row } from "./MessageList.tsx"
import { mountList } from "./reveal.ts"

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
  const handle = useRef<UI.VirtualListHandle>(null)
  const rows = useRef(o.rows)
  rows.current = o.rows
  useEffect(() => mountList({ rows: () => rows.current, handle: () => handle.current }), [])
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
  // Glass (a chat over its wallpaper): the list runs under the top bar and the composer, as on the web (app.css
  // `.glass-scroll`), with spacers keeping the first and last message clear at rest, and fades out under both.
  const list = (
    <UI.VirtualList
      ref={handle}
      items={o.rows}
      itemKey={(r) => r.key}
      renderItem={(r) => r.node}
      estimatedRowHeight={72}
      overscan={6}
      followEnd
      // New messages, edits and removals animate into place (One's defaults); a page of older ones loading above
      // lands at once, so what I'm reading doesn't move.
      motion={{ prepend: null }}
      header={
        <div className={o.listClassName} style={o.glass ? { paddingTop: under.top } : undefined}>
          {o.head}
        </div>
      }
      {...(o.glass ? { footer: <div style={{ height: under.bottom }} /> } : {})}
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
  )
  return (
    <div
      aria-label={o.label}
      className={cn("relative flex min-h-0 flex-1 flex-col", o.className)}
      style={o.glass ? { marginTop: -under.top, marginBottom: -under.bottom } : undefined}
    >
      {o.glass ? (
        // Around a plain view, not the list itself: the fade then always applies, as the web's mask does.
        <UI.EdgeFade
          top={{ size: under.top + 56 }}
          bottom={{ size: under.bottom + 16 }}
          curve="smooth"
          style={{ flex: 1 }}
        >
          <div className="flex min-h-0 flex-1 flex-col">{list}</div>
        </UI.EdgeFade>
      ) : (
        list
      )}
      <DayFloat label={day.label} shown={day.shown} />
    </div>
  )
}

/** How far the list runs under the top bar (its capsule row) and under the composer (one line, with its margin). */
const under = { top: 64, bottom: 76 }
