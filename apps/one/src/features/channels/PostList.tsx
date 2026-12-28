// The posts of the Feed (newest first) and of a Channel (oldest first, at its end): only the rows near the screen are drawn.
// It opens where I left off, says which posts were on screen, and keeps my place when others come over it.
import * as UI from "one/ui"
import { type ReactNode, type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react"
import { useVisible } from "../../app/visible.ts"
import { reducedMotion } from "../../motion/index.ts"
import { PageList } from "../../ui/index.ts"
import { UnderTabs } from "../shell/UnderTabs.tsx"

export interface PostRow {
  readonly key: string
  /** The posts it shows or folds away, for "seen". */
  readonly posts: ReadonlyArray<string>
  readonly node: ReactNode
}

export interface PostListHandle {
  readonly toTop: () => void
  readonly toStart: () => void
}

const web = process.env.ONE_PLATFORM === "web"

/** List → the row at its top as I last left it, and how far under the edge it was. */
const places = new Map<string, { readonly key: string; readonly y: number }>()

const keyOf = (r: PostRow) => r.key
const nodeOf = (r: PostRow) => r.node
/** What comes over the list while I read moves nothing. */
const STILL = { prepend: null, append: null, insert: null, remove: null, move: null, resize: null }
/** How long a post is on screen before it was seen. */
const LOOK = 250

export const PostList = ({
  id,
  label,
  rows,
  start = null,
  fromEnd = false,
  top,
  bottom,
  inset = top,
  handle,
  onSeen,
  onAway,
  onStart,
  onEnd,
  header,
  footer,
}: {
  /** Which list: its place is remembered. */
  id: string
  label: string
  rows: ReadonlyArray<PostRow>
  /** The row to open at the first time; null: at the beginning (or the end, with `fromEnd`). */
  start?: string | null
  /** The newest is last, and the list stays with it. */
  fromEnd?: boolean
  /** What covers the list there. */
  top: number
  bottom: number
  /** Room over `start`, clear of what floats there. */
  inset?: number
  handle?: Ref<PostListHandle>
  onSeen?: (posts: ReadonlyArray<string>) => void
  /** Whether I'm away from the newest post. */
  onAway?: (away: boolean) => void
  onStart?: () => void
  onEnd?: () => void
  header?: ReactNode
  footer?: ReactNode
}) => {
  const list = useRef<UI.VirtualListHandle>(null)
  const visible = useVisible()
  const live = useRef({ rows, inset, onSeen, onAway, visible })
  live.current = { rows, inset, onSeen, onAway, visible }
  /** Where each drawn row stands. */
  const frames = useRef(new Map<string, { y: number; height: number }>())
  const view = useRef({ y: 0, height: 0 })
  const range = useRef({ first: 0, end: 0 })
  const said = useRef(new Set<string>())

  const target = () => {
    const place = places.get(id)
    if (place && live.current.rows.some((r) => r.key === place.key)) return place
    return start === null ? null : { key: start, y: live.current.inset }
  }
  const [opening] = useState(target)
  // Rows are measured as they are drawn, and each one moves the rest: it shows once it stands still.
  const [settled, setSettled] = useState(opening === null)
  useLayoutEffect(() => {
    if (settled || opening === null) return
    let frame = 0
    let tries = 0
    let still = 0
    let was = Number.NaN
    const step = () => {
      const index = live.current.rows.findIndex((r) => r.key === opening.key)
      if (index < 0) return setSettled(true)
      const now = (frames.current.get(opening.key)?.y ?? Number.NaN) - view.current.y
      still = Math.abs(now - was) < 1 ? still + 1 : 0
      was = now
      if (still >= 2 || ++tries > 24) return setSettled(true)
      if (still === 0) list.current?.scrollToIndex({ index, viewOffset: opening.y, animated: false })
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [settled])

  /** Read once the list rests a moment, not at every step of a scroll. */
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const look = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const { rows, onSeen, visible } = live.current
      const { y, height } = view.current
      if (height === 0) return
      const from = y + top
      const to = y + height - bottom
      const seen: Array<string> = []
      let place: { key: string; y: number } | null = null
      for (const r of rows.slice(Math.max(0, range.current.first - 2), range.current.end + 2)) {
        const f = frames.current.get(r.key)
        if (!f) continue
        if (place === null && f.y + f.height > from) place = { key: r.key, y: f.y - y }
        // Most of it, or most of the screen, was it.
        const shown = Math.min(f.y + f.height, to) - Math.max(f.y, from)
        if (shown < Math.min(f.height * 0.6, (to - from) * 0.5)) continue
        // Seen by nobody, it isn't seen.
        if (!visible || !onSeen) continue
        for (const post of r.posts)
          if (!said.current.has(post)) {
            said.current.add(post)
            seen.push(post)
          }
      }
      if (place) places.set(id, place)
      if (seen.length) onSeen?.(seen)
    }, LOOK)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(look, [rows, settled, visible, onSeen === undefined])

  useImperativeHandle(handle, () => ({
    toTop: () => void list.current?.scrollTo({ y: 0, animated: !reducedMotion() }),
    toStart: () => {
      const index = live.current.rows.findIndex((r) => r.key === start)
      if (index < 0) return void list.current?.scrollTo({ y: 0, animated: !reducedMotion() })
      list.current?.scrollToIndex({ index, viewOffset: live.current.inset, animated: !reducedMotion() })
    },
  }))

  const drawn = (
    <div
      role="region"
      aria-label={label}
      aria-busy={!settled}
      data-post-list={id}
      className="flex min-h-0 flex-1 flex-col"
      style={{ opacity: settled ? 1 : 0 }}
    >
      <PageList
        ref={list}
        items={rows}
        itemKey={keyOf}
        renderItem={nodeOf}
        estimatedRowHeight={190}
        overscan={4}
        initialRowCount={8}
        motion={STILL}
        {...(fromEnd ? { followEnd: true } : {})}
        header={<div style={{ paddingTop: top }}>{header}</div>}
        end={
          <>
            <div style={{ paddingBottom: bottom }}>{footer}</div>
            <UnderTabs />
          </>
        }
        keyboardDismissMode="on-drag"
        onViewportLayout={(e) => {
          view.current.height = e.height
          look()
        }}
        onRange={(r) => {
          range.current = r
          // Only what is drawn is remembered: a list may hold thousands of rows.
          if (frames.current.size > 80) {
            const near = new Set(live.current.rows.slice(Math.max(0, r.first - 10), r.end + 10).map((x) => x.key))
            for (const key of frames.current.keys()) if (!near.has(key)) frames.current.delete(key)
          }
        }}
        onRowFrame={(i, frame) => {
          const r = live.current.rows[i]
          if (r) frames.current.set(r.key, frame)
        }}
        onScrollOffsetChange={(y) => {
          view.current.y = y
          live.current.onAway?.(y > 60)
          look()
        }}
        {...(onStart ? { onStartReached: onStart } : {})}
        {...(onEnd ? { onEndReached: onEnd } : {})}
      />
    </div>
  )
  // Under a floating bar the posts dissolve: the web does it with a mask (app.css), Android has none.
  return top === 0 ? (
    drawn
  ) : web ? (
    <div className="post-fade flex min-h-0 flex-1 flex-col">{drawn}</div>
  ) : (
    <UI.EdgeFade top={{ size: top }} curve="smooth" style={{ flex: 1 }}>
      {drawn}
    </UI.EdgeFade>
  )
}
