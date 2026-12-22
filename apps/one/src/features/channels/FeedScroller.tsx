// The Feed's scroll area on Android/iOS: one/ui's VirtualList, opening at the `start` row (where I left off). A post
// counts as seen by its card's frame against the viewport. The web has its own (FeedScroller.web.tsx).
import * as UI from "one/ui"
import { type ReactNode, type Ref, useImperativeHandle, useRef } from "react"
import { TAB_CLEARANCE } from "../shell/FloatingTabs.tsx"

export interface FeedRow {
  readonly key: string
  /** The posts the row shows, for "seen". */
  readonly posts: ReadonlyArray<string>
  readonly node: ReactNode
}

export interface FeedScrollerProps {
  /** Which feed: the web remembers my place in each. */
  readonly id: string
  readonly label: string
  readonly rows: ReadonlyArray<FeedRow>
  /** The row to open at; null opens at the top. */
  readonly start: string | null
  /** Room above the first row, and above `start` when it opens there (clear of the bar and the "new" pill). */
  readonly top: number
  readonly inset: number
  /** Web only: dissolve the top edge, behind the "new posts" pill (a gradient there kills the Android emulator). */
  readonly fade: boolean
  readonly handle: Ref<{ toTop: () => void; toStart: () => void }>
  readonly onSeen: (posts: ReadonlyArray<string>) => void
  /** Whether I'm scrolled away from the newest post. */
  readonly onAway: (away: boolean) => void
  readonly onEnd: () => void
}

export const FeedScroller = (o: FeedScrollerProps) => {
  const list = useRef<UI.VirtualListHandle>(null)
  const frames = useRef(new Map<string, { y: number; height: number }>())
  const reported = useRef(new Set<string>())
  const view = useRef({ y: 0, height: 0 })
  const startIndex = o.rows.findIndex((r) => r.key === o.start)
  // Opening at `start`: once every row above it is measured, scroll there. Until then nothing counts as seen.
  const placed = useRef(o.start === null)
  const toStart = () => {
    const f = o.start === null ? undefined : frames.current.get(o.start)
    // Kept here too: the scroll reports back later, and nothing above it was on screen.
    view.current.y = f ? Math.max(0, f.y - o.inset) : 0
    list.current?.scrollTo({ y: view.current.y })
  }
  const place = () => {
    if (placed.current || view.current.height === 0) return
    if (o.rows.slice(0, startIndex + 1).some((r) => !frames.current.has(r.key))) return
    placed.current = true
    toStart()
  }
  const see = () => {
    const { y, height } = view.current
    if (height === 0 || !placed.current) return
    for (const r of o.rows) {
      const f = frames.current.get(r.key)
      if (!f || r.posts.length === 0) continue
      const shown = Math.min(f.y + f.height, y + height) - Math.max(f.y, y)
      const fresh = r.posts.filter((id) => !reported.current.has(id))
      if (fresh.length === 0 || shown < Math.min(f.height * 0.6, height * 0.5)) continue
      for (const id of fresh) reported.current.add(id)
      o.onSeen(fresh)
    }
  }
  useImperativeHandle(o.handle, () => ({
    toTop: () => list.current?.scrollTo({ y: 0 }),
    toStart,
  }))
  return (
    <div aria-label={o.label} className="flex min-h-0 flex-1 flex-col">
      <UI.VirtualList
        ref={list}
        items={o.rows}
        itemKey={(r) => r.key}
        renderItem={(r) => <div className="px-2 pb-2">{r.node}</div>}
        estimatedRowHeight={220}
        overscan={4}
        initialRowCount={Math.max(10, startIndex + 6)}
        header={<div style={{ height: o.top }} />}
        footer={
          <div style={process.env.ONE_PLATFORM === "android" ? { paddingBottom: TAB_CLEARANCE } : { height: 24 }} />
        }
        style={{ flex: 1 }}
        onViewportLayout={(e) => {
          view.current.height = e.height
          place()
          see()
        }}
        onRowFrame={(i, frame) => {
          const r = o.rows[i]
          if (r) frames.current.set(r.key, frame)
          place()
          see()
        }}
        onScrollOffsetChange={(y) => {
          view.current.y = y
          o.onAway(y > 24)
          see()
        }}
        onEndReached={o.onEnd}
      />
    </div>
  )
}
