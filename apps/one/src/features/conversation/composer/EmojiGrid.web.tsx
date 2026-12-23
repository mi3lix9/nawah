// The emoji panel's list on the web: rows have fixed heights, so only the ones in view (and a few around them) are in
// the page. Each section is a box as tall as its rows, which makes its header stick and get pushed out by the next.
import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { EmojiGridProps } from "./EmojiGrid.tsx"
import { type GridRow, HEADER, heightOf, ROW } from "./emojiRows.ts"

/** Rows kept in the page past each edge of the view. */
const OVERSCAN = 4

export const EmojiGrid = (o: EmojiGridProps) => {
  const ref = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ from: 0, to: 12 * ROW })
  const { sections, tops, height } = useMemo(() => {
    const tops: Array<number> = []
    const sections: Array<{ header: GridRow; top: number; height: number; rows: Array<number> }> = []
    let y = 0
    o.rows.forEach((r, i) => {
      tops.push(y)
      if (r.kind === "header") sections.push({ header: r, top: y, height: 0, rows: [] })
      else sections.at(-1)!.rows.push(i)
      y += heightOf(r)
      sections.at(-1)!.height += heightOf(r)
    })
    return { sections, tops, height: y }
  }, [o.rows])

  const measure = () => {
    const el = ref.current!
    // In whole rows, so a scroll inside a row renders nothing.
    const from = (Math.floor(el.scrollTop / ROW) - OVERSCAN) * ROW
    const to = (Math.ceil((el.scrollTop + el.clientHeight) / ROW) + OVERSCAN) * ROW
    setView((v) => (v.from === from && v.to === to ? v : { from, to }))
    // The last section can be too short to reach the top.
    const end = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1
    const at = end ? sections.at(-1) : sections.findLast((s) => s.top <= el.scrollTop + 1)
    if (at) o.onSection(at.header.section.id)
  }
  const latest = useRef(measure)
  latest.current = measure
  const { onWidth } = o
  useLayoutEffect(() => {
    const el = ref.current!
    const seen = new ResizeObserver(() => {
      onWidth(el.clientWidth)
      latest.current()
    })
    seen.observe(el)
    onWidth(el.clientWidth)
    return () => seen.disconnect()
  }, [onWidth])
  useLayoutEffect(() => latest.current(), [o.rows])

  useImperativeHandle(o.handle, () => ({
    toSection: (id) => {
      ref.current!.scrollTop = sections.find((s) => s.header.section.id === id)?.top ?? 0
    },
    reveal: (row) => {
      const el = ref.current!
      const top = tops[row]
      if (top === undefined) return
      if (top - HEADER < el.scrollTop) el.scrollTop = top - HEADER
      else if (top + ROW > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW - el.clientHeight
    },
  }))

  return (
    <div
      ref={ref}
      role="grid"
      aria-label={o.label}
      aria-rowcount={o.rows.length}
      tabIndex={-1}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none"
      onScroll={() => {
        measure()
        o.onScroll()
      }}
    >
      <div role="presentation" className="relative" style={{ height }}>
        {sections.map((s) => {
          const near = s.top < view.to && s.top + s.height > view.from
          if (!near && !s.rows.includes(o.pinned)) return null
          return (
            <div
              key={s.header.key}
              role="rowgroup"
              aria-label={s.header.section.label}
              className="absolute inset-x-0"
              style={{ top: s.top, height: s.height }}
            >
              <div className="sticky top-0 z-[1]" style={{ height: HEADER }}>
                {o.renderRow(s.header)}
              </div>
              {s.rows.map((i) =>
                i === o.pinned || (tops[i]! + ROW > view.from && tops[i]! < view.to) ? (
                  <div
                    key={o.rows[i]!.key}
                    role="row"
                    aria-rowindex={i + 1}
                    className="absolute inset-x-0"
                    style={{ top: tops[i]! - s.top, height: ROW }}
                  >
                    {o.renderRow(o.rows[i]!)}
                  </div>
                ) : null,
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
