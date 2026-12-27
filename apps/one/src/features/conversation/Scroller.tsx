// The message list, on every platform: One's VirtualList, which draws only the rows near the screen, starts at the end and
// follows it, and holds the first message on screen where it is when older ones load, a picture gets its size or the
// window is resized. Around it: the day that floats over it while it scrolls, and the way back to the newest message.
import * as UI from "one/ui"
import { Values } from "one/values"
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { haptic, reducedMotion, snappy, spring } from "../../motion/index.ts"
import { KeepLive } from "../../ui/index.ts"
import { DayFloat, type ShowDay } from "./DayFloat.tsx"
import { JumpButton } from "./JumpButton.tsx"
import type { Row } from "./MessageList.tsx"
import { setTabStop } from "./message/tabStop.ts"
import { mountList, type Where } from "./reveal.ts"
import type { Insets } from "./Talk.tsx"
import { TalkSkeleton } from "./TalkSkeleton.tsx"

const web = process.env.ONE_PLATFORM === "web"

/** What moves when a row comes, goes or changes its size: on the app's own spring. */
const move = {
  layout: () => {
    const progress = Values.value(0)
    return { progress, finished: spring(progress, 1, snappy) }
  },
}
/** Older messages land at once: what I am reading stays where it is. */
const MOTION = { prepend: null, append: move, insert: move, remove: move, move, resize: move }

// The same functions on every draw: with new ones the list would go through all of its rows again.
const keyOf = (r: Row) => r.key
const nodeOf = (r: Row) => r.node

/** Further than this from the end, the way back shows. */
const AWAY = 160
const REST = 150
/** Longer than the glide to the end. */
const ARRIVE = 700
/** From when the first unread message is drawn: long enough for the rows around it to be measured. */
const SETTLE = 500
/** If it is never drawn, the list shows as it is. */
const GIVE_UP = 4000
/** Space between the bar and the first message, and between the last one and the composer. */
const GAP = 12

export const Scroller = ({
  rows,
  pane,
  label,
  insets,
  head,
  empty,
  onTop,
  sent = 0,
  wrote = false,
}: {
  rows: ReadonlyArray<Row>
  pane: Where
  label: string
  insets: Insets
  /** Above the rows, scrolling with them (a Thread's first message). */
  head?: ReactNode
  empty?: ReactNode
  /** Near the top: load an older page. */
  onTop?: () => void
  /** Goes up with every message I send: the list goes to it from wherever it was. */
  sent?: number
  /** I wrote here before the list was there: it opens at its end, not at the first unread message. */
  wrote?: boolean
}) => {
  const list = useRef<UI.VirtualListHandle>(null)
  const latest = useRef({ rows, insets })
  latest.current = { rows, insets }
  useEffect(
    () =>
      mountList({
        pane,
        rows: () => latest.current.rows,
        handle: () => list.current,
        top: () => latest.current.insets.top + GAP,
      }),
    [pane],
  )

  /** Each row's top in the list, by key. */
  const tops = useRef(new Map<string, number>())
  const at = useRef({ offset: 0, height: 0 })
  const [away, setAway] = useState(false)
  /** The newest message that has been on screen, for the count on the way back. */
  const [seen, setSeen] = useState(0)

  // It opens at the first unread message, and is only shown once it stands still there: rows above it are measured as
  // they are drawn, and each one moves the rest.
  const [settled, setSettled] = useState(() => wrote || !rows.some((r) => r.unread))
  useLayoutEffect(() => {
    if (settled) return
    let frame = 0
    const start = performance.now()
    /** When the first unread message was first drawn; until then there is nothing to stand still. */
    let drawn = 0
    let still = 0
    let was = Number.NaN
    const step = () => {
      const index = latest.current.rows.findIndex((r) => r.unread)
      if (index < 0) return setSettled(true)
      const time = performance.now()
      const top = tops.current.get(latest.current.rows[index]!.key)
      if (top !== undefined) {
        drawn ||= time
        const now = top - at.current.offset
        still = Math.abs(now - was) < 1 ? still + 1 : 0
        was = now
      }
      if (still >= 2 || (drawn > 0 && time - drawn > SETTLE) || time - start > GIVE_UP) return setSettled(true)
      if (still === 0)
        list.current?.scrollToIndex({ index, viewOffset: latest.current.insets.top + GAP, animated: false })
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [settled])

  // Once the list rests, Tab leads to the last message on screen; the arrow keys walk from there.
  const resting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const rest = () => {
    clearTimeout(resting.current)
    resting.current = setTimeout(() => {
      const { rows, insets } = latest.current
      const end = at.current.offset + at.current.height - insets.bottom
      let last: string | null = null
      let lowest = -Infinity
      for (const [key, y] of tops.current) {
        const id = byKey.current.get(key)?.id
        if (id !== undefined && y < end - 24 && y > lowest) {
          last = id
          lowest = y
        }
      }
      setTabStop(pane, last ?? rows.findLast((r) => r.id !== undefined)?.id ?? null)
    }, REST)
  }
  useEffect(() => {
    if (settled) rest()
    return () => clearTimeout(resting.current)
  }, [settled, rows.length])

  /** Goes to the newest message, and sees that it gets there: on a slow device rows still being measured move the end. */
  const following = useRef(true)
  const arriving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const toEnd = (animated: boolean) => {
    list.current?.scrollToEnd({ animated })
    let tries = 0
    const check = () => {
      if (following.current || ++tries > 6) return
      list.current?.scrollToEnd({ animated: false })
      arriving.current = setTimeout(check, ARRIVE)
    }
    clearTimeout(arriving.current)
    arriving.current = setTimeout(check, ARRIVE)
  }
  useEffect(() => () => clearTimeout(arriving.current), [])

  const first = useRef(sent)
  useEffect(() => {
    if (sent === first.current) return
    first.current = sent
    // Still on its way to the first unread message: what I just wrote comes first.
    setSettled(true)
    toEnd(settled && !reducedMotion())
  }, [sent])

  /** Its state is its own: a scroll must not draw the list again. */
  const showDay = useRef<ShowDay>(() => {})
  /** The day of the topmost message under the bar: of the rows measured so far, the last that starts above it. */
  const dayAt = (offset: number) => {
    const line = offset + insets.top + 40
    let day: number | undefined
    let best = -Infinity
    for (const [key, y] of tops.current) {
      const row = byKey.current.get(key)
      // The day's own line is right here and says it.
      if (row?.day && y > offset + insets.top - 20 && y < line + 20) return undefined
      if (y > line || y <= best || row?.at === undefined) continue
      best = y
      day = row.at
    }
    return day
  }
  const byKey = useRef(new Map<string, Row>())

  const newer = away ? countNewer(rows, seen) : 0
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <Fade>
        <div
          role="log"
          aria-live="off"
          aria-label={label}
          inert={!settled}
          className="flex min-h-0 flex-1 flex-col"
          style={{ opacity: settled ? 1 : 0 }}
        >
          <UI.VirtualList
            ref={list}
            items={rows}
            itemKey={keyOf}
            renderItem={nodeOf}
            estimatedRowHeight={56}
            overscan={web ? 8 : 6}
            initialRowCount={16}
            followEnd
            // A Thread reads from its first message down, however short.
            {...(head ? { contentStyle: { justifyContent: "flex-start" } } : {})}
            {...(settled ? { motion: MOTION } : {})}
            header={
              <div className="mx-auto w-full max-w-column px-3" style={{ paddingTop: insets.top + GAP }}>
                <KeepLive />
                {head}
              </div>
            }
            footer={<div style={{ height: insets.bottom + GAP }} />}
            empty={empty}
            keyboardDismissMode="interactive"
            style={{ flex: 1 }}
            onRowFrame={(i, frame) => {
              const row = latest.current.rows[i]
              if (!row) return
              tops.current.set(row.key, frame.y)
              byKey.current.set(row.key, row)
            }}
            onRange={({ first, end }) => {
              // Only what is drawn is remembered: a chat may hold thousands of rows.
              const keys = new Set(latest.current.rows.slice(Math.max(0, first - 4), end + 4).map((r) => r.key))
              for (const key of tops.current.keys())
                if (!keys.has(key)) {
                  tops.current.delete(key)
                  byKey.current.delete(key)
                }
              // On its way to the first unread message it passes the last ones: nobody saw those.
              if (!settled) return
              const newest = latest.current.rows.slice(first, end).reduce((n, r) => Math.max(n, r.seq ?? 0), 0)
              setSeen((n) => Math.max(n, newest))
            }}
            onScrollOffsetChange={(offset) => {
              at.current.offset = offset
              rest()
            }}
            onViewportLayout={(e) => {
              at.current.height = e.height
              rest()
            }}
            onScroll={(e) => {
              // Somebody's own scroll, not the list following its end.
              if (e.userInitiated) {
                clearTimeout(arriving.current)
                showDay.current(dayAt(e.offset.y))
              }
              following.current = e.followingEnd
              setAway(!e.followingEnd && e.content.height - e.viewport.height - e.offset.y > AWAY)
            }}
            {...(onTop ? { onStartReached: onTop } : {})}
          />
        </div>
      </Fade>
      {settled ? null : (
        <div className="absolute inset-0 flex">
          <TalkSkeleton insets={insets} />
        </div>
      )}
      <DayFloat show={showDay} top={insets.top} />
      <JumpButton
        shown={away && settled}
        newer={newer}
        bottom={insets.bottom}
        onClick={() => {
          haptic("select")
          toEnd(!reducedMotion())
        }}
      />
    </div>
  )
}

/** How many of the unread messages are still below. */
const countNewer = (rows: ReadonlyArray<Row>, seen: number) => {
  let n = 0
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!
    if (row.seq !== undefined && row.seq <= seen) break
    if (row.fresh) n++
  }
  return n
}

/** The messages dissolve under the top bar. The web does it with a mask (app.css); Android has none. */
const Fade = ({ children }: { children: ReactNode }) =>
  web ? (
    <div className="talk-fade flex min-h-0 flex-1 flex-col">{children}</div>
  ) : (
    <UI.EdgeFade top={{ size: 72 }} curve="smooth" style={{ flex: 1 }}>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </UI.EdgeFade>
  )
