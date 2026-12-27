// How the panes move. Each has one value: how far it is drawn from its own place. Opening and closing spring it, a
// finger holds it, and a resize sets it; one that folds or unfolds the window (one pane to several, or back) springs it.
// While anything moves the pane under it stays drawn; at rest nothing carries a transform, so `position: fixed` inside a
// pane still means the window.
import { type Value, Values } from "one/values"
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { fadeMs } from "@nawah/ui/tokens"
import {
  fadeOf,
  type Leg,
  reducedMotion,
  restsAfter,
  smooth,
  snappy,
  type Spring,
  spring,
  springAt,
  useReducedMotion,
} from "../motion/index.ts"
import { dir } from "./appearance.ts"
import { type Glide, glide } from "./glide" // no extension: the platform file wins
import type { Layout } from "./layout.ts"
import { type PaneId, PANES, type Placed, startOf } from "./panes.ts"

const web = process.env.ONE_PLATFORM === "web"
/** Values are in window pixels: the end is to the left in Arabic. */
const SIGN = dir === "rtl" ? -1 : 1
/** How far the pane under a sliding one steps aside, as a part of the window. */
const ASIDE = 0.2
/** A finger faster than this has flicked. */
const FLICK = 500

/** The browser gets a movement as its places this far apart, in ms. */
const STEP = 1000 / 60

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
  /** A finger stopped it on its way. */
  readonly caught: () => void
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
  /** Under reduced motion a pane that closes fades out where it stands, or where a finger left it, and only then is away; one
   *  that a finger gives back fades out there, and in at its place. */
  const fading = useRef(new Set<PaneId>())
  const fadeOut = async (id: PaneId, to: number) => {
    const fade = fadeOf(value[id])
    fading.current.add(id)
    // From the next frame: the draw that closes it can take longer than the whole fade.
    await new Promise((drawn) => requestAnimationFrame(drawn))
    if (!(await fade.setSource(Values.timing(0, { duration: fadeMs })))) return
    // Opened again meanwhile: it comes back.
    if (aim.current[id] !== to) return void fade.setSource(Values.timing(1, { duration: fadeMs }))
    value[id].set(to)
    if (to === 0) await fade.setSource(Values.timing(1, { duration: fadeMs }))
    else fade.set(1)
  }

  /** What the browser plays now, over the values, which go the same way at the same time: whoever takes over finds the
   *  pane where it is seen. */
  const playing = useRef<Glide | null>(null)
  const legs = useRef(new Map<PaneId, Leg>())
  /** The legs whose springs run already. */
  const begun = useRef(new WeakSet<Leg>())
  const stopPlaying = () => {
    playing.current?.stop()
    playing.current = null
    legs.current.clear()
  }
  const land = () => {
    running.current--
    settle()
  }
  /** Where each pane is drawn when the values are these: `offset`, below, for one moment. */
  const drawnAt = (v: PerPane<number>): PerPane<number> => {
    if (!single) return v
    const cover = each((id) => Math.min(1, Math.max(0, 1 - (v[id] * SIGN) / width)))
    const over = { main: cover.side, rooms: Math.max(cover.main, cover.side) }
    const by = aside * width * SIGN
    return {
      side: v.side,
      main: v.main - over.main * by,
      rooms: v.rooms - over.rooms * by,
      list: v.list - Math.max(cover.rooms, over.rooms) * by,
    }
  }
  /** Hands the movements `run` has collected to the browser, and starts their springs in step with it. */
  const play = () => {
    // What flies already goes on from where it is, beside what starts now.
    for (const [id, leg] of legs.current) if (begun.current.has(leg)) run(id, leg.to, leg.token)
    const mine = new Map(legs.current)
    if (mine.size === 0) return
    playing.current?.stop()
    const still = each((id) => value[id].get())
    const steps = Math.ceil(Math.max(...[...mine.values()].map((leg) => restsAfter(leg, 0.4, STEP))) / STEP)
    const places = Array.from({ length: steps + 2 }, (_, i) =>
      drawnAt(
        each((id) => {
          const leg = mine.get(id)
          return !leg ? still[id] : i > steps ? leg.to : springAt(leg, i * STEP).at
        }),
      ),
    )
    const moved = PANES.filter((id) => drawn.current.has(id) && places.some((p) => p[id] !== places[0]![id]))
    const glides = glide(
      moved.map((id) => ({ id, xs: places.map((p) => p[id]) })),
      STEP,
    )
    playing.current = glides
    const go = (ago: number) => {
      // Something else has them by now: a finger, a resize, the way back.
      const current = playing.current === glides
      for (const [id, leg] of mine) {
        if (!current || legs.current.get(id) !== leg) land()
        else {
          const now = springAt(leg, ago)
          begun.current.add(leg)
          value[id].set(now.at)
          void spring(value[id], leg.to, leg.token, now.velocity).then(() => {
            if (legs.current.get(id) === leg) legs.current.delete(id)
            land()
          })
        }
      }
    }
    if (glides) void glides.started.then(go)
    else go(0)
  }
  const run = (id: PaneId, to: number, token: Spring, velocity?: number, letGo = false) => {
    aim.current[id] = to
    running.current++
    if (web && !reducedMotion()) {
      const speed = velocity ?? value[id].velocity()
      value[id].stopAnimation()
      legs.current.set(id, { from: value[id].get(), to, token, velocity: speed })
      return
    }
    if (reducedMotion() && (value[id].get() === 0 ? to !== 0 : letGo))
      return void fadeOut(id, to).then(() => {
        fading.current.delete(id)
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
    // Between one pane and several the panes slide to their new places; any other resize follows the window's edge.
    const folds = was.layout.width !== width && (was.layout.panes === 1) !== single
    const drew = still()
    const jump =
      drew ||
      (!folds &&
        (was.layout.width !== width ||
          was.layout.height !== layout.height ||
          was.layout.panes !== layout.panes ||
          was.layout.listWidth !== layout.listWidth ||
          was.layout.sideWidth !== layout.sideWidth))
    for (const id of PANES) {
      const box = placed.boxes[id]
      const before = was.placed.boxes[id]
      // With one pane, what the one on top covered wasn't on screen: unfolding brings it in beside that one.
      const covered = folds && !single && PANES.indexOf(id) < PANES.indexOf(was.placed.top)
      const old = covered && box.away !== 0 ? { ...before, shown: false } : before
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
        !(covered && !old.shown) && (old.shown || flying || at !== old.away * SIGN)
          ? at + (startOf(old, was.layout.width) - startOf(box, width)) * SIGN
          : box.away * SIGN
      if (from === at && aim.current[id] === to && (flying || at === to || fading.current.has(id))) continue
      const speed = value[id].velocity()
      if (from !== at) value[id].set(from)
      if (from !== to) run(id, to, smooth, speed)
      else {
        aim.current[id] = to
        legs.current.delete(id)
      }
    }
    if (jump) stopPlaying()
    else if (legs.current.size > 0) play()
    settle()
    // So that landing there is a change, and draws the panes at rest.
    if (running.current > 0) setAtRest((k) => (k === key ? "" : k))
    // Everything this reads belongs to the arrangement `key` names.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // At rest nothing carries a transform.
  useLayoutEffect(() => {
    if (!moving) stopPlaying()
  }, [moving])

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
    caught: stopPlaying,
    held: () => {
      if (playing.current) stopPlaying()
      holding.current = true
      setFinger(true)
    },
    released: (id, { at, velocity, dragged }) => {
      holding.current = false
      const gone = width * SIGN
      const speed = velocity * SIGN
      const closes = dragged ? at * SIGN + speed * 0.2 > width / 2 : aim.current[id] === gone
      run(id, closes ? gone : 0, Math.abs(speed) > FLICK ? snappy : smooth, velocity, true)
      play()
      return dragged && closes
    },
  }
}
