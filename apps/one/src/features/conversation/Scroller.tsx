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
  // Unfolding or resizing wraps every message again: the one I was reading stays where it was, or the newest if I was
  // there. Where I am is noted once the list rests, and not while a new width lays it out: the list moves by itself then.
  const place = useRef<{ readonly key: string; readonly y: number } | null>(null)
  const live = useRef({ offset: 0, atEnd: true, width: 0, fitting: false })
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const note = () => {
    const { offset, atEnd } = live.current
    let at: typeof place.current = null
    if (!atEnd)
      for (const r of rows.current) {
        const top = tops.current.get(r.key)
        if (top === undefined) continue
        if (top > offset + under.top) break
        at = { key: r.key, y: top - offset }
      }
    place.current = at
  }
  const moved = () => {
    if (live.current.fitting) return
    clearTimeout(timer.current)
    timer.current = setTimeout(note, 150)
  }
  const fit = () => {
    const at = place.current
    if (at === null) return void handle.current?.scrollToEnd({ animated: false })
    const index = rows.current.findIndex((r) => r.key === at.key)
    if (index >= 0) void handle.current?.scrollToIndex({ index, viewPosition: 0, viewOffset: at.y, animated: false })
  }
  const resized = (e: { width: number }) => {
    const before = live.current.width
    live.current.width = e.width
    if (before === 0 || before === e.width) return
    clearTimeout(timer.current)
    live.current.fitting = true
    // Again once the rows around it have their new heights.
    fit()
    timer.current = setTimeout(() => {
      fit()
      timer.current = setTimeout(() => {
        fit()
        live.current.fitting = false
      }, 250)
    }, 120)
  }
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
      onScrollOffsetChange={(offset) => {
        day.show(topAt(offset))
        live.current.offset = offset
        moved()
      }}
      onScroll={(e) => {
        live.current.atEnd = e.followingEnd
        moved()
      }}
      onViewportLayout={resized}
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
