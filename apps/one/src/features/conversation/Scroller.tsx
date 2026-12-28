// The message list, on every platform: One's VirtualList, which draws only the rows near the screen, starts at the end and
// follows it, and holds the first message on screen where it is when older ones load, a picture gets its size or the
// window is resized. Around it: the day that floats over it while it scrolls, and the way back to the newest message.
import * as UI from "one/ui"
import { useValue, Values } from "one/values"
import { type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useLayout } from "../../app/layout.ts"
import { useVisible } from "../../app/visible.ts"
import { haptic, reducedMotion, snappy, spring } from "../../motion/index.ts"
import { KeepLive, PageList } from "../../ui/index.ts"
import { DayFloat, type ShowDay } from "./DayFloat.tsx"
import { RaiseCtx, takeRaised } from "./composer/raise.tsx"
import { JumpButton } from "./JumpButton.tsx"
import type { Row } from "./MessageList.tsx"
import { setTabStop } from "./message/tabStop.ts"
import { ShapeCtx, useGlide } from "./glide.ts"
import { newestOnScreen } from "./onScreen.ts"
import { Preview } from "./Preview.tsx"
import { mountList, type Where } from "./reveal.ts"
import type { Insets } from "./Talk.tsx"
import { TalkSkeleton } from "./TalkSkeleton.tsx"

const web = process.env.ONE_PLATFORM === "web"
const IOS = process.env.ONE_PLATFORM === "ios"
const android = process.env.ONE_PLATFORM === "android"

/** What moves when a row comes, goes or changes its size: on the app's own spring, or `atOnce`. */
const motionOf = (atOnce: () => boolean) => {
  const move = {
    layout: () => {
      if (atOnce()) return { progress: Values.value(1), finished: Promise.resolve() }
      const progress = Values.value(0)
      return { progress, finished: spring(progress, 1, snappy) }
    },
  }
  // Older messages land at once: what I am reading stays where it is.
  return { prepend: null, append: move, insert: move, remove: move, move, resize: move }
}

// The same function on every draw: with a new one the list would go through all of its rows again.
const keyOf = (r: Row) => r.key

interface Drawn {
  readonly row: Row
  readonly el: HTMLElement
}
/** How long a row that was being written still takes a new size at once: its end comes with its last words. */
const WRITTEN = 400
/**
 * A row of the list, known by its key in `drawn` for as long as it is drawn. A row that grew shows its new part as the
 * list's spring goes; one that is being written grows again before that, and would never show its end: it has its size
 * at once.
 */
const DrawnRow = ({ row, drawn }: { row: Row; drawn: Map<string, Drawn> }) => {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const mine = { row, el: box.current! }
    drawn.set(row.key, mine)
    return () => {
      if (drawn.get(row.key) === mine) drawn.delete(row.key)
    }
  }, [row, drawn])
  const writing = row.writing === true
  const [atOnce, setAtOnce] = useState(writing)
  if (writing && !atOnce) setAtOnce(true)
  useEffect(() => {
    if (writing || !atOnce) return
    const timer = setTimeout(() => setAtOnce(false), WRITTEN)
    return () => clearTimeout(timer)
  }, [writing, atOnce])
  return (
    <UI.VirtualList.ItemTransition layoutKey={0} {...(atOnce || row.shapes ? { resize: null } : {})}>
      <div ref={box}>{row.node}</div>
    </UI.VirtualList.ItemTransition>
  )
}

/** Further than this from the end, the way back shows. */
const AWAY = 160
const REST = 150
/** So many screens before the oldest message here, older ones are asked for (iOS). */
const AHEAD = 3
/** How often what is on screen is looked at while the list moves. */
const LOOK = 150
/** Longer than the glide to the end. */
const ARRIVE = 700
/** From when the first unread message is drawn: long enough for the rows around it to be measured. */
const SETTLE = 500
/** The same for the first show. A phone draws the rows over it one by one, each of another height than guessed: in a chat of
 *  10,000 messages it stands right after a second, and shown before that it would go up and down under the reader. */
const FIRST = web ? SETTLE : 1500
/** As near as a list can be put to a place: the browser scrolls by whole pixels. */
const NEAR = 0.6
/** While its rows are measured for the first time nothing moves: a list that doesn't fill its window yet takes one that
 *  grows for a scroll, and would send the others the wrong way. */
const OPENING = 150
/** So few rows have nothing to scroll past: a Thread that began with what I just sent shows it at once. */
const FEW = 4
/** If it is never drawn, the list shows as it is. */
const GIVE_UP = 4000
/** A bubble cut by no more than a line counts as whole. One that is cut by more wraps again out of sight, and would move
 *  the first whole one if it were held. */
const EDGE = 1
/** The most a list is held back while a window folds, in ms. */
const HELD = 300
/** Android: without a move for this long a fling is over; it still holds the list a while after its last visible step. */
const STILL = 300
/** Space between the bar and the first message, and between the last one and the composer. */
const GAP = 12

export const Scroller = ({
  rows: loaded,
  pane,
  label,
  insets,
  head,
  empty,
  onTop,
  onSeen,
  sent = 0,
  wrote = false,
  early = false,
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
  /** The newest message on screen (its `seq`; 0: none of them), while somebody can see it; null once the list is gone. */
  onSeen?: (seq: number | null) => void
  /** Goes up with every message I send: the list goes to it from wherever it was. */
  sent?: number
  /** I wrote here before the list was there: it opens at its end, not at the first unread message. */
  wrote?: boolean
  /** Nothing comes over the messages after them (a Room's pinned line, a Bot's summary): the first unread ones may show while
   *  the list looks for them. */
  early?: boolean
}) => {
  const list = useRef<UI.VirtualListHandle>(null)
  const visible = useVisible()
  /** Android: a page of older messages waits until the list stands still. A fling goes on from the place it had, and would leave
   *  the reader hundreds of messages up. A new row at the end shows at once, and the page with it. */
  const moving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [, stands] = useState(0)
  const drawnRows = useRef(loaded)
  const waiting = useRef(false)
  waiting.current =
    moving.current !== undefined &&
    loaded[0]?.key !== drawnRows.current[0]?.key &&
    loaded.at(-1)?.key === drawnRows.current.at(-1)?.key
  const rows = waiting.current ? drawnRows.current : loaded
  drawnRows.current = rows
  const moves = () => {
    clearTimeout(moving.current)
    moving.current = setTimeout(() => {
      moving.current = undefined
      if (waiting.current) stands((n) => n + 1)
    }, STILL)
  }
  useEffect(() => () => clearTimeout(moving.current), [])
  // It opens at the first unread message, and is only shown once it stands still there: rows above it are measured as
  // they are drawn, and each one moves the rest. A phone draws the first rows before it goes to its end, so there a list
  // that opens at its end waits as well.
  const [settled, setSettled] = useState(() => wrote || (!rows.some((r) => r.unread) && (web || rows.length <= FEW)))
  /** The first rows it draws are the ones it opens at, not its last: those would be drawn for nothing. */
  const [begin] = useState(() => {
    const unread = rows.findIndex((r) => r.unread)
    return settled || unread < 0 ? null : Math.max(0, unread - 2)
  })
  /** The first unread row, shown on a phone where it will stand while the list looks for its place. */
  const preview = web || settled || !early ? -1 : rows.findIndex((r) => r.unread)
  /** Somebody has scrolled. A phone that opens at the first unread message draws no row over the screen before that: each
   *  one it draws there is of another height than guessed, and moves what is being read. */
  const [moved, setMoved] = useState(false)
  const latest = useRef({ rows, insets, onSeen, onTop, shown: settled && visible })
  latest.current = { rows, insets, onSeen, onTop, shown: settled && visible }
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

  const box = useRef<HTMLDivElement>(null)
  const [drawn] = useState(() => new Map<string, Drawn>())
  const nodeOf = useCallback((r: Row) => <DrawnRow row={r} drawn={drawn} />, [drawn])
  /** The rows from `first` up to `end` are drawn, or about to be. */
  const range = useRef({ first: 0, end: 0 })
  /** Where a row stands now, from the top of the list's window. Measured: `onRowFrame` tells a row's place when that row is
   *  drawn, and not when the rows above it push it. */
  const placeOf = (el: HTMLElement) => {
    const { top, height } = el.getBoundingClientRect()
    return { y: top - (box.current?.getBoundingClientRect().top ?? 0), height }
  }
  const topOf = (i: number) => {
    const el = drawn.get(latest.current.rows[i]?.key ?? "")?.el
    return el && placeOf(el).y
  }
  /** The last row that starts above `line`, by halving; before the first drawn one: none. */
  const rowAt = (line: number) => {
    let from = range.current.first
    let to = Math.min(range.current.end, latest.current.rows.length)
    while (from < to) {
      const middle = (from + to) >> 1
      if ((topOf(middle) ?? Infinity) <= line) from = middle + 1
      else to = middle
    }
    return from - 1
  }
  const height = useRef(0)
  const width = useRef(0)
  /** The last row stands over the message bar: nothing is left to scroll to. */
  const atEnd = () => {
    const el = drawn.get(latest.current.rows.at(-1)?.key ?? "")?.el
    if (!el || height.current === 0) return false
    const at = placeOf(el)
    return at.y + at.height <= height.current - latest.current.insets.bottom + 1
  }
  /** How much lower than its place the list's end is let go: more than the space it ends with. */
  const pastEnd = () => {
    const el = drawn.get(latest.current.rows.at(-1)?.key ?? "")?.el
    if (!el || height.current === 0) return 0
    const at = placeOf(el)
    return height.current - latest.current.insets.bottom - GAP - at.y - at.height
  }
  const [away, setAway] = useState(false)
  /** The newest message that has been on screen, for the count on the way back. */
  const [seen, setSeen] = useState(0)
  const seenTo = useRef(0)

  /** The top of the list: how far it is scrolled, measured. */
  const start = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (settled) return
    let frame = 0
    const began = performance.now()
    /** When the row it opens at was first drawn; until then there is nothing to stand still. */
    let since = 0
    let still = 0
    let was = Number.NaN
    const step = () => {
      const index = latest.current.rows.findIndex((r) => r.unread)
      const { rows } = latest.current
      if (rows.length === 0 || (web && index < 0)) return setSettled(true)
      const time = performance.now()
      const now = topOf(index < 0 ? rows.length - 1 : index)
      // iOS scrolls past the end when asked to, and stays there, with nothing under the last message.
      const past = IOS ? pastEnd() : 0
      if (past > 1 && offset.current > 1) {
        still = 0
        list.current?.scrollTo({ y: Math.max(0, offset.current - past), animated: false })
        frame = requestAnimationFrame(step)
        return
      }
      if (now !== undefined) {
        since ||= time
        // Standing still elsewhere is no arrival: a phone scrolls by rows it has only guessed, and measures them after.
        const there = (index >= 0 && Math.abs(now - latest.current.insets.top - GAP) < 2) || atEnd()
        still = there && Math.abs(now - was) < 1 ? still + 1 : 0
        was = now
      }
      if (still >= (web ? 2 : 3) || (since > 0 && time - since > FIRST) || time - began > GIVE_UP)
        return setSettled(true)
      // To its end it goes by itself.
      const atTheEnd = IOS && now !== undefined && now > latest.current.insets.top + GAP && atEnd()
      if (still === 0 && index >= 0 && !atTheEnd) {
        const viewOffset = latest.current.insets.top + GAP
        const from = start.current && -placeOf(start.current).y
        // By its number it is a guess, and on a phone another one in every frame. Once it is drawn the way there is measured.
        if (web || now === undefined || from === null)
          list.current?.scrollToIndex({ index, viewOffset, animated: false })
        else list.current?.scrollTo({ y: Math.max(0, from + now - viewOffset), animated: false })
      }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [settled])

  // What is on screen is seen, once the list stands where it opens and as it moves.
  const looking = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const look = () => {
    looking.current ??= setTimeout(() => {
      looking.current = undefined
      const { insets, onSeen, shown } = latest.current
      if (!shown || !onSeen || height.current === 0) return
      onSeen(newestOnScreen([...drawn.values()], placeOf, insets.top, height.current - insets.bottom))
    }, LOOK)
  }
  useEffect(look, [rows, settled, visible, insets.bottom])
  useEffect(
    () => () => {
      clearTimeout(looking.current)
      latest.current.onSeen?.(null)
    },
    [],
  )

  // One says once that the start is near, and again only after it was left: somebody who waits up there gets page after page.
  const offset = useRef(0)
  const top = rows[0]?.key
  const grown = useRef(0)
  useEffect(() => {
    grown.current = performance.now()
    const timer = setTimeout(() => {
      if (!following.current && offset.current < height.current / 2) latest.current.onTop?.()
    }, LOOK)
    return () => clearTimeout(timer)
  }, [top])

  // Another width wraps every message again, and the list holds its topmost row, which is under the bar: what is being
  // read is the first one below it. Known once the list rests, it goes back to where it was; at the end the list stays there.
  const reading = useRef<{ readonly key: string; readonly y: number } | null>(null)
  const fitting = useRef(0)
  const opened = useRef({ at: 0, rows: 0 })
  useLayoutEffect(() => {
    if (settled) opened.current = { at: performance.now(), rows: latest.current.rows.length }
  }, [settled])
  /** Until another row comes: that one is sent, or answers, and moves the others. */
  const opening = () =>
    performance.now() - opened.current.at < OPENING && latest.current.rows.length === opened.current.rows
  const [motion] = useState(() => motionOf(() => fitting.current !== 0 || opening()))
  /** Where what a row says begins: its bubble, under the gap over it. */
  const saidAt = (i: number) => {
    const el = drawn.get(latest.current.rows[i]?.key ?? "")?.el
    return el && placeOf(el.querySelector?.("[data-bubble]") ?? el).y
  }
  const saysSomething = (i: number) =>
    drawn.get(latest.current.rows[i]?.key ?? "")?.el.querySelector?.("[data-stop]") != null
  /** Space over the first row, when that is what keeps a message in its place: at the start of a chat there is nothing to
   *  scroll back by. */
  const [spare, setSpare] = useState(0)
  const spared = useRef(0)
  spared.current = spare
  const note = () => {
    const { rows, insets } = latest.current
    // A row that starts under the bar may show its whole message below it.
    const above = rowAt(insets.top)
    const top = (saidAt(above) ?? -Infinity) >= insets.top - EDGE ? above : above + 1
    // What somebody said, not the day or the notice over it: those wrap too, and would move it.
    let i = top
    while (i < range.current.end && !saysSomething(i)) i++
    if ((saidAt(i) ?? Infinity) > height.current - insets.bottom) i = top
    const y = saidAt(i)
    reading.current = following.current || y === undefined ? null : { key: rows[i]!.key, y: y - insets.top }
  }
  /** Natively the rows have the new width a frame before the list holds its place, and nothing can be measured until then:
   *  that frame would show other messages, so it shows none. At its end the list has no place to hold. */
  const { width: wide } = useLayout()
  const wideWas = useRef(wide)
  const held = useValue(1)
  const letGo = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useLayoutEffect(() => {
    if (web || wideWas.current === wide) return
    wideWas.current = wide
    if (!reading.current) return
    held.set(0)
    // The list may have kept its own width: then `fit` isn't asked.
    clearTimeout(letGo.current)
    letGo.current = setTimeout(() => held.set(1), HELD)
  }, [wide])
  useEffect(() => () => clearTimeout(letGo.current), [])
  /** At its end a list on a phone follows it, but not while it lies under a Thread or Details, where a fold leaves it a few
   *  messages up: it is taken there until it stands. */
  const stayAtEnd = () => {
    const began = performance.now()
    let still = 0
    cancelAnimationFrame(fitting.current)
    const step = () => {
      still = atEnd() ? still + 1 : 0
      const time = performance.now() - began
      if ((still > 3 && time > SETTLE) || time > GIVE_UP) return void (fitting.current = 0)
      if (still === 0) list.current?.scrollToEnd({ animated: false })
      fitting.current = requestAnimationFrame(step)
    }
    fitting.current = requestAnimationFrame(step)
  }
  const fit = () => {
    if (!web) requestAnimationFrame(() => held.set(1))
    const place = reading.current
    if (!place) return web || !following.current ? undefined : stayAtEnd()
    const began = performance.now()
    let still = 0
    cancelAnimationFrame(fitting.current)
    const step = () => {
      const index = latest.current.rows.findIndex((r) => r.key === place.key)
      const want = latest.current.insets.top + place.y
      const now = saidAt(index)
      still = now !== undefined && Math.abs(now - want) <= NEAR ? still + 1 : 0
      const time = performance.now() - began
      // Rows around it may still be measured after it first stands right.
      if (index < 0 || (still > 3 && time > SETTLE) || time > GIVE_UP) return void (fitting.current = 0)
      // By what is measured, while it is drawn: the way to a row by its number is a guess until all before it are measured,
      // and the list says how far it is scrolled only later, so its start is measured too.
      const from = start.current && -placeOf(start.current).y
      if (now === undefined || from === null) list.current?.scrollToIndex({ index, viewOffset: want, animated: false })
      else if (still === 0) {
        const to = from + now - want
        // More space where the start is in the way; what was added before goes first when there is room again.
        const more = Math.max(-spared.current, -to)
        if (to < 0 || spared.current > 0) setSpare(spared.current + more)
        list.current?.scrollTo({ y: Math.max(0, to + more), animated: false })
      }
      fitting.current = requestAnimationFrame(step)
    }
    // After the list's own hold: both at once would go twice as far.
    fitting.current = requestAnimationFrame(step)
  }
  useEffect(() => () => cancelAnimationFrame(fitting.current), [])

  // Once the list rests, Tab leads to the last message on screen; the arrow keys walk from there.
  const resting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const rest = () => {
    clearTimeout(resting.current)
    resting.current = setTimeout(() => {
      if (fitting.current === 0) note()
      const { rows, insets } = latest.current
      const lowest = rowAt(height.current - insets.bottom - 24)
      const last = rows.findLastIndex((r, i) => r.id !== undefined && i <= lowest)
      setTabStop(pane, rows[last]?.id ?? rows.findLast((r) => r.id !== undefined)?.id ?? null)
    }, REST)
  }
  useEffect(() => {
    if (settled) {
      // Known from the first moment too: a phone may be turned before the list has rested.
      if (fitting.current === 0) note()
      rest()
    }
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

  // The composer gets lower with what I sent, higher and lower with what I reply to, and the list at its end goes along by as
  // much, in one step. It is drawn where it was and takes that way with the composer, on the same spring.
  const raised = useContext(RaiseCtx)
  const sink = useValue(0)
  /** The way back stands on the composer, wherever the list is. */
  const above = useValue(0)
  const sinking = useRef<HTMLDivElement>(null)
  const under = useRef(insets.bottom)
  const justSent = useRef(sent)
  useLayoutEffect(() => {
    const by = under.current - insets.bottom
    under.current = insets.bottom
    const mine = justSent.current !== sent
    justSent.current = sent
    const pill = takeRaised(raised)
    if (!web || !settled || by === 0 || reducedMotion()) return
    if (pill) {
      above.set(above.get() - by)
      void spring(above, 0, snappy, pill.lift.velocity())
    }
    if (!following.current || !(pill || (mine && by > 0))) return
    const { classList } = sinking.current as unknown as { classList: Record<"add" | "remove", (name: string) => void> }
    // It would go to its new end by itself, but a frame later.
    list.current?.scrollToEnd({ animated: false })
    // From where it is drawn: a line over the composer may come while the composer still grows.
    sink.set(sink.get() - by)
    classList.remove("at-rest")
    void spring(sink, 0, snappy, pill?.lift.velocity() ?? 0).then((there) => there && classList.add("at-rest"))
  }, [insets.bottom])

  /** How high each row was when the list last measured it. */
  const [heights] = useState(() => new Map<string, number>())
  const glide = useGlide()
  /** The row `key` has another shape now. At its end the list stands on it: all over it, and the row, are moved by that. */
  const reshaped = (key: string) => {
    const el = drawn.get(key)?.el
    const before = heights.get(key)
    if (!web || !el || before === undefined) return
    const { height, y } = placeOf(el)
    heights.set(key, height)
    // Out of sight above it moves nothing that is seen.
    if (!settled || !following.current || Math.max(y + height, y + before) < latest.current.insets.top) return
    const { rows } = latest.current
    const upTo = rows.findIndex((r) => r.key === key)
    glide(
      rows.slice(0, upTo + 1).flatMap((r) => drawn.get(r.key)?.el ?? []),
      before - height,
    )
  }
  const onShape = useCallback((within: HTMLElement) => {
    for (const { row, el } of drawn.values()) if (el.contains(within)) return shape.current(row.key)
  }, [])
  const shape = useRef(reshaped)
  shape.current = reshaped
  // A Bot begins to write, or is done.
  const last = rows.at(-1)
  const turn = useRef({ key: last?.key, writing: last?.writing === true })
  useLayoutEffect(() => {
    const before = turn.current
    turn.current = { key: last?.key, writing: last?.writing === true }
    if (!last) return
    if (before.key === last.key && before.writing !== turn.current.writing) return reshaped(last.key)
    // The list tells how high it is only later, and a Bot may begin before that.
    const el = web && !heights.has(last.key) && drawn.get(last.key)?.el
    if (el) heights.set(last.key, placeOf(el).height)
  }, [last])

  const first = useRef(sent)
  useEffect(() => {
    if (sent === first.current) return
    first.current = sent
    // Still on its way to the first unread message: what I just wrote comes first.
    setSettled(true)
    // At its end already the list moves up by itself, on the app's own spring, with what comes in under it.
    toEnd(settled && !following.current && !reducedMotion())
  }, [sent])

  /** Its state is its own: a scroll must not draw the list again. */
  const showDay = useRef<ShowDay>(() => {})
  /** The day of the topmost message under the bar. */
  const topDay = () => {
    const { rows, insets } = latest.current
    const line = insets.top + 40
    const i = rowAt(line)
    // The day's own line is right here and says it.
    for (const j of [i - 1, i, i + 1]) {
      const y = rows[j]?.day ? topOf(j) : undefined
      if (y !== undefined && y > insets.top - 20 && y < line + 20) return undefined
    }
    return rows[i]?.at
  }

  const newer = away ? countNewer(rows, seen) : 0
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <Fade>
        <div
          ref={sinking}
          className="flex min-h-0 flex-1 flex-col at-rest"
          motion={web ? { translateY: sink } : { opacity: held }}
        >
          <div
            ref={box}
            role="log"
            aria-live="off"
            aria-label={label}
            inert={!settled}
            className="flex min-h-0 flex-1 flex-col"
            style={{ opacity: settled ? 1 : 0, ["--under" as string]: `${insets.bottom + GAP}px` }}
          >
            <ShapeCtx value={onShape}>
              <PageList
                ref={list}
                items={rows}
                itemKey={keyOf}
                renderItem={nodeOf}
                estimatedRowHeight={56}
                // In screens, not rows: One draws all of them in one go when a scroll ends. None before the first show. Android
                // keeps none after the first scroll either: it cost half as much again in every frame of one.
                overscan={web ? (settled ? 3 : 0) : begin === null || moved ? 6 : 0}
                initialRowCount={16}
                {...(begin === null ? {} : { initialIndex: begin })}
                followEnd
                // A Thread reads from its first message down, however short.
                {...(head ? { contentStyle: { justifyContent: "flex-start" } } : {})}
                {...(settled ? { motion } : {})}
                header={
                  <div
                    ref={start}
                    className="mx-auto w-full max-w-column px-3"
                    style={{ paddingTop: insets.top + GAP + spare }}
                  >
                    <KeepLive />
                    {head}
                  </div>
                }
                footer={<div style={{ height: insets.bottom + GAP }} />}
                empty={empty}
                keyboardDismissMode="interactive"
                // One grew or shrank: others may have come on screen.
                onRowFrame={(index, frame) => {
                  const key = latest.current.rows[index]?.key
                  if (key !== undefined) heights.set(key, frame.height)
                  look()
                }}
                onRange={({ first, end }) => {
                  range.current = { first, end }
                  // On its way to the first unread message it passes the last ones: nobody saw those.
                  if (!settled) return
                  const newest = latest.current.rows.slice(first, end).reduce((n, r) => Math.max(n, r.seq ?? 0), 0)
                  // Asked first: a row comes into view many times a second, and a state set to what it was draws the list all the same.
                  if (newest <= seenTo.current) return
                  seenTo.current = newest
                  setSeen(newest)
                }}
                onScrollOffsetChange={(y) => {
                  offset.current = y
                  // One asks half a screen before the edge, and a quick fling is at the edge by then.
                  // Just after a page has come the list still says where it was before.
                  if (
                    IOS &&
                    settled &&
                    moved &&
                    y < height.current * AHEAD &&
                    performance.now() - grown.current > LOOK * 2
                  )
                    latest.current.onTop?.()
                  if (android && settled) moves()
                  rest()
                  look()
                }}
                onViewportLayout={(e) => {
                  height.current = e.height
                  if (width.current !== 0 && width.current !== e.width) fit()
                  width.current = e.width
                  rest()
                  look()
                }}
                onScroll={(e) => {
                  // Somebody's own scroll, not the list following its end.
                  if (e.userInitiated) {
                    if (!web && !android && !moved) setMoved(true)
                    clearTimeout(arriving.current)
                    cancelAnimationFrame(fitting.current)
                    fitting.current = 0
                    showDay.current(topDay())
                  }
                  // Under another pane, or while the width changes, it is not somebody who left the end.
                  if (web || e.followingEnd || e.userInitiated || (latest.current.shown && fitting.current === 0))
                    following.current = e.followingEnd
                  setAway(!e.followingEnd && e.content.height - e.viewport.height - e.offset.y > AWAY)
                }}
                {...(onTop ? { onStartReached: onTop } : {})}
              />
            </ShapeCtx>
          </div>
        </div>
        {settled || preview < 0 ? null : <Preview rows={rows} from={preview} insets={insets} gap={GAP} />}
      </Fade>
      {settled || preview >= 0 ? null : (
        <div className="absolute inset-0 flex">
          <TalkSkeleton insets={insets} quiet={!web} />
        </div>
      )}
      <DayFloat show={showDay} top={insets.top} />
      <JumpButton
        shown={away && settled}
        newer={newer}
        bottom={insets.bottom}
        shift={above}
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
      <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
    </UI.EdgeFade>
  )
