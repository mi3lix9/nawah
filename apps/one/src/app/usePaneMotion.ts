// How the panes move. Each has one value: how far it is drawn from its own place. Opening and closing spring it, a
// finger holds it, and a resize sets it. While anything moves the pane under it stays drawn; at rest nothing carries
// a transform, so `position: fixed` inside a pane still means the window.
import { type Value, Values } from "one/values"
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { fadeMs } from "@nawah/ui/tokens"
import { fadeOf, reducedMotion, smooth, snappy, type Spring, spring, useReducedMotion } from "../motion/index.ts"
import { dir } from "./appearance.ts"
import type { Layout } from "./layout.ts"
import { type PaneId, PANES, type Placed, startOf } from "./panes.ts"

/** Values are in window pixels: the end is to the left in Arabic. */
const SIGN = dir === "rtl" ? -1 : 1
/** How far the pane under a sliding one steps aside, as a part of the window. */
const ASIDE = 0.2
/** A finger faster than this has flicked. */
const FLICK = 500

type PerPane<A> = Record<PaneId, A>
const each = <A>(f: (id: PaneId) => A): PerPane<A> => ({
  list: f("list"),
  rooms: f("rooms"),
  main: f("main"),
  side: f("side"),
})

const restOf = (placed: Placed, id: PaneId) => {
  const box = placed.boxes[id]
  return box.shown ? 0 : box.away * SIGN
}

export interface PaneMotion {
  /** Something moves, or a finger holds it. */
  readonly moving: boolean
  /** Whether that pane is part of what moves: open, or on its way out. */
  readonly drawn: (id: PaneId) => boolean
  /** Bind as `translateX` while `moving`. */
  readonly offset: Readonly<PerPane<Value<number>>>
  /** The value a drag of that pane moves. */
  readonly value: Readonly<PerPane<Value<number>>>
  readonly held: () => void
  /** The finger let go: true when that closes the pane. */
  readonly released: (id: PaneId, release: { at: number; velocity: number; dragged: boolean }) => boolean
}

/** `still`: put the panes in place without moving them (the browser already did). */
export const usePaneMotion = (placed: Placed, layout: Layout, still: () => boolean): PaneMotion => {
  const single = layout.panes === 1
  // Then a pane fades in over one that stands still.
  const aside = useReducedMotion() ? 0 : ASIDE
  const { width } = layout
  const key = JSON.stringify([layout.panes, width, layout.height, placed.boxes])
  const [value] = useState(() => each((id) => Values.value(restOf(placed, id))))
  const [atRest, setAtRest] = useState(key)
  const [finger, setFinger] = useState(false)
  const last = useRef({ placed, layout, key })
  /** Every pane that has been open since things last stood still. */
  const drawn = useRef(new Set<PaneId>())
  /** Movements that haven't ended, and whether a finger holds a pane. */
  const running = useRef(0)
  const holding = useRef(false)
  // Gone back before it landed, the arrangement is the one it last stood still in, and the panes still move.
  const moving = key !== atRest || finger || running.current > 0
  if (!moving) drawn.current = new Set()
  for (const id of PANES) if (placed.boxes[id].shown) drawn.current.add(id)
  const aim = useRef(each((id) => restOf(placed, id)))

  const settle = () => {
    const moves = PANES.some((id) => Math.abs(value[id].get() - aim.current[id]) > 0.5)
    if (running.current > 0 || holding.current || moves) return
    setAtRest(last.current.key)
    setFinger(false)
  }
  /** Under reduced motion a pane that closes fades out where it stands, and only then is away. */
  const fadeOut = async (id: PaneId, to: number) => {
    const fade = fadeOf(value[id])
    // From the next frame: the draw that closes it can take longer than the whole fade.
    await new Promise((drawn) => requestAnimationFrame(drawn))
    if (!(await fade.setSource(Values.timing(0, { duration: fadeMs })))) return
    // Opened again meanwhile: it comes back.
    if (aim.current[id] !== to) return void fade.setSource(Values.timing(1, { duration: fadeMs }))
    value[id].set(to)
    fade.set(1)
  }
  const run = (id: PaneId, to: number, token: Spring, velocity?: number) => {
    aim.current[id] = to
    running.current++
    if (reducedMotion() && to !== 0 && value[id].get() === 0)
      return void fadeOut(id, to).then(() => {
        running.current--
        settle()
      })
    void spring(value[id], to, token, velocity).then(async () => {
      // Under reduced motion it has jumped, and fades in where it is.
      if (reducedMotion()) await new Promise<void>((faded) => setTimeout(() => faded(), fadeMs))
      running.current--
      // Taken over, not landed, it may stand still too: a resize put it where it belongs.
      settle()
    })
  }

  useLayoutEffect(() => {
    const was = last.current
    last.current = { placed, layout, key }
    if (was.key === key) return
    // A pane that is no longer pulled back may lose its finger without a word; one that still is says so again.
    holding.current = false
    const jump =
      was.layout.width !== width ||
      was.layout.height !== layout.height ||
      was.layout.panes !== layout.panes ||
      was.layout.listWidth !== layout.listWidth ||
      was.layout.sideWidth !== layout.sideWidth ||
      still()
    for (const id of PANES) {
      const old = was.placed.boxes[id]
      const box = placed.boxes[id]
      const to = restOf(placed, id)
      const at = value[id].get()
      const flying = value[id].velocity() !== 0
      if (jump || (!old.shown && !box.shown && !flying)) {
        value[id].set(to)
        aim.current[id] = to
        continue
      }
      // Its place may have moved under it: draw it where it was, or bring it in from where it would go.
      const from =
        old.shown || flying || at !== old.away * SIGN
          ? at + (startOf(old, width) - startOf(box, width)) * SIGN
          : box.away * SIGN
      if (from === at && aim.current[id] === to && (flying || at === to)) continue
      const speed = value[id].velocity()
      if (from !== at) value[id].set(from)
      if (from === to) aim.current[id] = to
      else run(id, to, smooth, speed)
    }
    settle()
    // So that landing there is a change, and draws the panes at rest.
    if (running.current > 0) setAtRest((k) => (k === key ? "" : k))
    // Everything this reads belongs to the arrangement `key` names.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const offset = useMemo(() => {
    if (!single) return value
    // 1 while that pane covers the ones under it, 0 once it is off screen.
    const cover = each((id) =>
      Values.interpolate(
        value[id],
        [0, width * SIGN].sort((a, b) => a - b),
        SIGN > 0 ? [1, 0] : [0, 1],
        { left: "clamp", right: "clamp" },
      ),
    )
    const under = (id: PaneId, by: Value<number>) => Values.add(value[id], Values.multiply(by, -aside * width * SIGN))
    const main = cover.side
    const rooms = Values.max(cover.main, main)
    return {
      side: value.side,
      main: under("main", main),
      rooms: under("rooms", rooms),
      list: under("list", Values.max(cover.rooms, rooms)),
    }
  }, [single, value, width, aside])

  return {
    moving,
    drawn: (id) => drawn.current.has(id),
    offset,
    value,
    held: () => {
      holding.current = true
      setFinger(true)
    },
    released: (id, { at, velocity, dragged }) => {
      holding.current = false
      const gone = width * SIGN
      const speed = velocity * SIGN
      const closes = dragged ? at * SIGN + speed * 0.2 > width / 2 : aim.current[id] === gone
      run(id, closes ? gone : 0, Math.abs(speed) > FLICK ? snappy : smooth, velocity)
      return dragged && closes
    },
  }
}
