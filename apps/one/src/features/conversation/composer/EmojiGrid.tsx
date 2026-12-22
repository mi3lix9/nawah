// The emoji panel's list on Android/iOS: one/ui's VirtualList, with the current section's header drawn over its top.
// The web has its own (EmojiGrid.web.tsx).
import { Gestures, useGesture } from "one/gestures"
import * as UI from "one/ui"
import { type ReactNode, type Ref, useImperativeHandle, useRef, useState } from "react"
import { type GridRow, heightOf, ROW, type SectionId } from "./emojiRows.ts"

export interface EmojiGridHandle {
  toSection: (id: SectionId) => void
  /** Scrolls just enough to show the row clear of the sticky header. */
  reveal: (row: number) => void
}

export interface EmojiGridProps {
  readonly label: string
  readonly rows: ReadonlyArray<GridRow>
  /** Kept mounted out of view: the row with the keyboard's cell. */
  readonly pinned: number
  readonly renderRow: (row: GridRow) => ReactNode
  readonly handle: Ref<EmojiGridHandle>
  /** The section at the top of the view. */
  readonly onSection: (id: SectionId) => void
  readonly onWidth: (width: number) => void
  readonly onScroll: () => void
  /** Native: a long press on the cell last pressed. The web times it itself. */
  readonly onHold: () => void
}

/** The system's long press: it gives way to a scroll, which a timer here can outrun on a slow phone. */
const Row = ({ height, onHold, children }: { height: number; onHold: () => void; children: ReactNode }) => {
  const ref = useGesture(Gestures.longPress({ onStart: onHold }))
  return (
    <div ref={ref} style={{ height }}>
      {children}
    </div>
  )
}

export const EmojiGrid = (o: EmojiGridProps) => {
  const list = useRef<UI.VirtualListHandle>(null)
  const [top, setTop] = useState(0)
  const headerAt = (id: SectionId) => o.rows.findIndex((r) => r.kind === "header" && r.section.id === id)
  useImperativeHandle(o.handle, () => ({
    toSection: (id) => list.current?.scrollToIndex({ index: Math.max(0, headerAt(id)), viewPosition: 0 }),
    reveal: (row) => list.current?.scrollToIndex({ index: row, viewPosition: 0.5 }),
  }))
  const section = (o.rows[top] ?? o.rows[0])?.section
  return (
    <div aria-label={o.label} className="relative flex min-h-0 flex-1 flex-col">
      <UI.VirtualList
        ref={list}
        items={o.rows}
        itemKey={(r) => r.key}
        renderItem={(r) => (
          <Row height={heightOf(r)} onHold={o.onHold}>
            {o.renderRow(r)}
          </Row>
        )}
        estimatedRowHeight={ROW}
        overscan={6}
        initialRowCount={12}
        keyboardDismissMode="on-drag"
        style={{ flex: 1 }}
        onViewportLayout={(e) => o.onWidth(e.width)}
        onRange={({ first }) => {
          setTop(first)
          const at = o.rows[first]
          if (at) o.onSection(at.section.id)
        }}
        onScrollOffsetChange={o.onScroll}
      />
      {section ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0">
          {o.renderRow({ kind: "header", key: "top", section })}
        </div>
      ) : null}
    </div>
  )
}
