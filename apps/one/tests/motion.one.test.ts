import { expect, test } from "one/test"
import { Values } from "one/values"
import type { GestureEvent } from "one/gestures"
import { bounce, fadeMs, layoutTokens, smooth, snappy } from "@nawah/ui/tokens"
import { flight } from "../src/motion/box.ts"
import { restsAfter, springAt } from "../src/motion/curve.ts"
import { type Drag, dragHandlers, type DragRelease } from "../src/motion/dragHandlers.ts"
import { readerSays, reducedMotion } from "../src/motion/reduced.ts"
import { fadeOf, spring } from "../src/motion/spring.ts"
import { steady } from "../src/motion/useRefs.ts"
import { merge } from "../src/styles/merge.ts"

const wait = (ms: number) => new Promise<void>((done) => setTimeout(() => done(), ms))
const near = (a: number, b: number, by: number) => {
  if (Math.abs(a - b) > by) throw new Error(`${a} is not within ${by} of ${b}`)
}

/** What `look` saw within `ms`. A busy machine stops the whole test for 100 ms and more, and the values go on meanwhile:
 *  what is read after such a stop says nothing, so it looks again. */
const within = async <A>(ms: number, look: () => Promise<A> | A): Promise<A> => {
  for (let i = 0; i < 50; i++) {
    const start = performance.now()
    const seen = await look()
    if (performance.now() - start < ms) return seen
  }
  throw new Error(`never ran for ${ms} ms without a stop`)
}

/** Runs `f` with the system's Reduce Motion on or off. */
const withReduced = async (on: boolean, f: () => Promise<void> | void) => {
  const g = globalThis as { matchMedia?: unknown }
  const before = Object.getOwnPropertyDescriptor(globalThis, "matchMedia")
  Object.defineProperty(globalThis, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({ matches: on && query.includes("reduce") }),
  })
  try {
    await f()
  } finally {
    if (before) Object.defineProperty(globalThis, "matchMedia", before)
    else delete g.matchMedia
  }
}

const event = (x: number, vx = 0): GestureEvent => ({
  x: 0,
  y: 0,
  windowX: 500 + x,
  windowY: 0,
  translation: { x, y: 0 },
  delta: { x: 0, y: 0 },
  velocity: { x: vx, y: 0 },
  focal: { x: 0, y: 0 },
  scale: 1,
  rotation: 0,
  pointers: 1,
  inside: true,
  source: "touch",
  durationMs: 0,
})

test("a spring lands on its end and says so", () =>
  withReduced(false, async () => {
    const x = Values.value(100)
    expect(await spring(x, 0, snappy)).toBe(true)
    expect(x.get()).toBe(0)
    expect(x.velocity()).toBe(0)
  }))

test("a spring starts at the finger's speed, in units per second", () =>
  withReduced(false, async () => {
    const x = Values.value(0)
    const gone = await within(100, async () => {
      x.set(0)
      void spring(x, 0, smooth, 1000)
      await wait(20)
      return x.get()
    })
    // smooth from rest at its end: x(t) = v·t·e^(−ωt), so it goes the finger's way first, though its end is behind.
    if (!(gone > 5)) throw new Error(`${gone} went nowhere`)
    x.stopAnimation()
  }))

test("turned around in flight it keeps its speed, and the first promise says it was taken over", () =>
  withReduced(false, async () => {
    const x = Values.value(0)
    const { first, speed, at, later, second } = await within(90, async () => {
      x.set(0)
      const first = spring(x, 300, smooth, 0)
      await wait(60)
      const [speed, at] = [x.velocity(), x.get()]
      const second = spring(x, 0, smooth)
      await wait(8)
      return { first, speed, at, later: x.get(), second }
    })
    if (!(speed > 500)) throw new Error(`too slow: ${speed}`)
    if (!(later > at)) throw new Error("it stopped dead instead of slowing down")
    expect(await first).toBe(false)
    expect(await second).toBe(true)
  }))

test("reduced motion: spring jumps, and only the element that asked for it fades", () =>
  withReduced(true, async () => {
    expect(reducedMotion()).toBe(true)
    const [x, y] = [Values.value(0), Values.value(0)]
    const fade = fadeOf(x)
    expect(fade.get()).toBe(1)
    const { done, faded } = await within(fadeMs / 2, async () => {
      x.set(0)
      const done = spring(x, 200, smooth, 900)
      return { done, faded: fade.get() }
    })
    expect(await done).toBe(true)
    expect(x.get()).toBe(200)
    expect(x.velocity()).toBe(0)
    if (!(faded < 1)) throw new Error("no fade")
    await wait(fadeMs + 40)
    expect(fade.get()).toBe(1)
    await spring(y, 10, snappy)
    expect(y.get()).toBe(10)
    // Already there: nothing moves, so nothing fades.
    await spring(x, 200, smooth)
    expect(fade.get()).toBe(1)
  }))

test("the setting is read live, not once", async () => {
  await withReduced(true, () => expect(reducedMotion()).toBe(true))
  await withReduced(false, () => {
    expect(reducedMotion()).toBe(false)
    // A mounted hook wins: native may have no such media query.
    const off = readerSays(true)
    expect(reducedMotion()).toBe(true)
    const changed = readerSays(false)
    off()
    expect(reducedMotion()).toBe(false)
    changed()
  })
})

/** A clock the test moves. */
let time = 0
const at = (ms: number) => void (time = ms)

const dragged = (options: Partial<Drag> = {}, late = 1) => {
  const value = options.value ?? Values.value(0)
  const releases: DragRelease[] = []
  const handlers = dragHandlers(
    () => ({ axis: "x", onRelease: (r) => releases.push(r), ...options, value }),
    () => time,
    late,
  )
  at(0)
  return { value, releases, handlers }
}

test("a drag follows the finger 1:1 from where the value is, without the distance the pan took to start", () => {
  const { value, releases, handlers } = dragged({ value: Values.value(40) })
  handlers.onBegin(event(0))
  handlers.onStart(event(12))
  expect(value.get()).toBe(40)
  handlers.onChange(event(13))
  expect(value.get()).toBe(41)
  at(80)
  handlers.onChange(event(-88))
  expect(value.get()).toBe(-60)
  // One's own speed isn't asked: 88 px in 80 ms.
  handlers.onFinalize(event(-88, -750), true)
  expect(releases).toEqual([{ at: -60, velocity: -1100, dragged: true }])
})

test("the speed at the release is that of the last 100 ms", () => {
  const speed = (moves: ReadonlyArray<readonly [ms: number, x: number]>, end: readonly [ms: number, x: number]) => {
    const { releases, handlers } = dragged()
    handlers.onBegin(event(0))
    handlers.onStart(event(0))
    for (const [ms, x] of moves) {
      at(ms)
      handlers.onChange(event(x, 2000))
    }
    at(end[0])
    // What One says after a rest: most of the last movement's speed.
    handlers.onFinalize(event(end[1], 1600), true)
    return Math.round(releases[0]!.velocity)
  }
  const fast = [10, 20, 30, 40, 50].map((ms) => [ms, ms * 2] as const)
  expect(speed(fast, [50, 100])).toBe(2000)
  // It rested: nothing, and a twitch as it lifts is only the twitch.
  expect(speed(fast, [350, 100])).toBe(0)
  expect(speed([...fast, [350, 104]], [352, 104])).toBe(40)
  // It turned round in time: that is where it goes.
  expect(speed([...fast, [250, 40]], [260, 20])).toBe(-800)
  // Slowly all the way.
  expect(
    speed(
      [
        [100, 10],
        [200, 20],
        [300, 30],
      ],
      [400, 40],
    ),
  ).toBe(100)
})

test("a phone that hears of the last moves late still knows a flick from a finger that rested", () => {
  const PHONE = 4
  const speed = (moves: ReadonlyArray<readonly [ms: number, x: number]>, ones: number) => {
    const { releases, handlers } = dragged({}, PHONE)
    handlers.onBegin(event(0))
    handlers.onStart(event(0))
    for (const [ms, x] of moves) {
      at(ms)
      handlers.onChange(event(x))
    }
    handlers.onFinalize(event(moves.at(-1)![1], ones), true)
    return Math.round(releases[0]!.velocity)
  }
  // As a phone reported it: 108 px in 120 ms, the last 71 ms of it at once.
  const flick = [
    [33, 30],
    [49, 45],
    [66, 60],
    [83, 75],
    [99, 90],
    [170, 106],
    [186, 108],
  ] as const
  expect(speed(flick, 902)).toBe(902)
  // The same finger rested, and twitched as it lifted: One still says 902.
  expect(speed([...flick, [700, 110]], 902)).toBe(80)
  // One's speed is of a way it no longer goes, or slower than what was measured.
  expect(speed([...flick, [260, 60]], 902)).toBe(-300)
  expect(speed(flick, 100)).toBe(330)
})

test("the speed counts from the press, not from where the pan took the touch", () => {
  const { releases, handlers } = dragged()
  // A busy page: one move is all it hears of 96 px in 64 ms, and One's translation starts there.
  const late = { ...event(0), windowX: 596 }
  handlers.onBegin(event(0))
  at(64)
  handlers.onStart(late)
  handlers.onChange(late)
  handlers.onFinalize(late, true)
  expect(releases).toEqual([{ at: 0, velocity: 1500, dragged: true }])
})

test("a press to be left alone (a mouse that selects text) neither moves nor stops the value", () => {
  const { value, releases, handlers } = dragged({ value: Values.value(40), ignore: () => true })
  handlers.onBegin(event(0))
  handlers.onStart(event(12))
  handlers.onChange(event(200))
  handlers.onFinalize(event(200, 900), true)
  expect(value.get()).toBe(40)
  expect(releases).toEqual([])
})

test("a touch stops a moving value where it is, and the drag goes on from there", () =>
  withReduced(false, async () => {
    const { value, releases, handlers } = dragged()
    const flying = spring(value, 300, smooth)
    await wait(60)
    handlers.onBegin(event(0))
    const stopped = value.get()
    if (!(stopped > 0 && stopped < 300)) throw new Error(`not in flight: ${stopped}`)
    expect(await flying).toBe(false)
    await wait(30)
    expect(value.get()).toBe(stopped)
    handlers.onStart(event(10))
    at(100)
    handlers.onChange(event(30))
    near(value.get(), stopped + 20, 0.001)
    handlers.onFinalize(event(30, 400), true)
    expect(releases.length).toBe(1)
    expect(releases[0]?.velocity).toBe(300)
  }))

test("a tap that stopped a moving value is released too; a tap on one at rest is nothing", () =>
  withReduced(false, async () => {
    const { value, releases, handlers } = dragged()
    handlers.onBegin(event(0))
    handlers.onFinalize(event(0), false)
    expect(releases.length).toBe(0)
    void spring(value, 300, smooth)
    await wait(60)
    handlers.onBegin(event(0))
    handlers.onFinalize(event(0, 90), false)
    expect(releases).toEqual([{ at: value.get(), velocity: 0, dragged: false }])
  }))

test("limit holds the value, and a gesture the system takes away has no speed", () => {
  const { value, releases, handlers } = dragged({ limit: (at) => Math.max(-50, Math.min(0, at)) })
  handlers.onBegin(event(0))
  handlers.onStart(event(0))
  handlers.onChange(event(-400))
  expect(value.get()).toBe(-50)
  handlers.onChange(event(80))
  expect(value.get()).toBe(0)
  handlers.onFinalize(event(80, 500), false)
  expect(releases).toEqual([{ at: 0, velocity: 0, dragged: false }])
})

test("following a finger stays under reduced motion", () =>
  withReduced(true, () => {
    const { value, handlers } = dragged()
    handlers.onBegin(event(0))
    handlers.onStart(event(0))
    handlers.onChange(event(25))
    expect(value.get()).toBe(25)
  }))

test("a shared element starts exactly over its first box", () => {
  const over = { x: 100, y: 50, width: 400, height: 200 }
  expect(flight(over, over)).toEqual({ x: 0, y: 0, scaleX: 1, scaleY: 1 })
  expect(flight({ x: 10, y: 80, width: 100, height: 100 }, over)).toEqual({ x: -90, y: 30, scaleX: 0.25, scaleY: 0.5 })
  // A box not laid out yet must not make an infinite scale.
  expect(flight(over, { x: 0, y: 0, width: 0, height: 0 }).scaleX).toBe(1)
})

test("bounce is snappy with less damping", () => {
  expect(bounce.stiffness).toBe(snappy.stiffness)
  expect(bounce.damping < snappy.damping).toBe(true)
})

test("a short window with two panes keeps the short rows and the smaller text", () => {
  expect(layoutTokens("short", 2)).toEqual({ row: 52, photo: 40, bar: 48, body: 15.5 })
})

test("merge knows the token classes: a size and a color stay together, two of a kind don't", () => {
  expect(merge("text-name text-muted")).toBe("text-name text-muted")
  expect(merge("text-sm text-name")).toBe("text-name")
  expect(merge("rounded-lg rounded-card")).toBe("rounded-card")
  expect(merge("h-10 h-hit")).toBe("h-hit")
  expect(merge("max-w-md max-w-column")).toBe("max-w-column")
  expect(merge("duration-200 duration-snappy ease-out ease-snappy")).toBe("duration-snappy ease-snappy")
})

test("the curve handed to the browser is the one One's springs take, also begun late or with a finger's speed", () =>
  withReduced(false, async () => {
    for (const token of [smooth, snappy])
      for (const velocity of [0, -2400]) {
        const leg = { from: 390, to: 0, token, velocity }
        expect(springAt(leg, 0).at).toBe(390)
        near(springAt(leg, 0).velocity, velocity, 0.001)
        near(springAt(leg, 700).at, 0, 0.5)
        // Taken over after 80 ms by another that starts from there, it goes on the same way.
        const then = springAt(leg, 80)
        const late = { ...leg, from: then.at, velocity: then.velocity }
        for (const ms of [20, 90, 200]) near(springAt(late, ms).at, springAt(leg, 80 + ms).at, 0.001)
        // One's own, by the same clock.
        const x = Values.value(390)
        const soonest = Date.now()
        void spring(x, 0, token, velocity)
        const latest = Date.now()
        await wait(60)
        const [before, at, after] = [Date.now(), x.get(), Date.now()]
        const [a, b] = [springAt(leg, before - latest - 1).at, springAt(leg, after - soonest + 1).at]
        if (at > Math.max(a, b) + 0.5 || at < Math.min(a, b) - 0.5)
          throw new Error(`${at} is not between ${a} and ${b}`)
        x.stopAnimation()
        const rest = restsAfter(leg, 0.4, 10)
        near(springAt(leg, rest).at, 0, 0.4)
      }
  }))

test("an element that is given back at once keeps its gesture; one that goes, or gets another gesture, loses it", async () => {
  const log: Array<string> = []
  const gesture = (name: string) => (el: unknown) => {
    log.push(`${name} on ${String(el)}`)
    return () => void log.push(`${name} off`)
  }
  const box: { current: unknown } = { current: null }
  const [swipe, press] = [gesture("swipe"), gesture("press")]
  const keep = steady()
  let leave = keep(box, swipe)("row")
  for (let draw = 0; draw < 3; draw++) {
    leave()
    leave = keep(box, swipe)("row")
    await wait(1)
  }
  expect(log).toEqual(["swipe on row"])
  leave()
  leave = keep(box, press)("row")
  await wait(1)
  expect(log).toEqual(["swipe on row", "swipe off", "press on row"])
  expect(box.current).toBe("row")
  leave()
  await wait(1)
  expect(log.at(-1)).toBe("press off")
  expect(box.current).toBe(null)
})
