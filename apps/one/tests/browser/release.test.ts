import { afterAll, expect, test } from "bun:test"
import { comes, open, stop } from "./app.ts"

afterAll(stop)
const LONG = 150_000

type Move = readonly [ms: number, y: number]
/** 1000 px/s, seen every 8 ms. */
const FLICK: ReadonlyArray<Move> = Array.from({ length: 12 }, (_, i) => [(i + 1) * 8, (i + 1) * 8])

/**
 * Drags the open sheet down by its list, on a page this many times slower, and lets go `lift` ms after the press. Every
 * event says when it happened, so the finger is as fast on a busy machine as on an idle one: only the page hears of it
 * late.
 */
const drag = async (slower: number, moves: ReadonlyArray<Move>, lift: number) => {
  const app = await open("/kit", 390, 844)
  const sheets = () => app.read<number>('return document.querySelectorAll("[data-surface]").length')
  const top = () => app.read<number>('return Math.round(box(document.querySelector("[data-surface]")).y)')
  await app.tap("Long sheet")
  await comes(top, 84)
  await app.view.cdp("Emulation.setCPUThrottlingRate", { rate: slower })
  const press = Date.now()
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", ms: number, y = 0) =>
    app.view.cdp("Input.dispatchTouchEvent", {
      type,
      timestamp: (press + ms) / 1000,
      touchPoints: type === "touchEnd" ? [] : [{ x: 195, y: 500 + y }],
    })
  await touch("touchStart", 0)
  for (const [ms, y] of moves) await touch("touchMove", ms, y)
  await touch("touchEnd", lift)
  return { sheets, top }
}

for (const slower of [1, 4, 6, 12]) {
  test.concurrent(
    `page ${slower} × slower: a sheet let go in full flight closes`,
    async () => comes((await drag(slower, FLICK, 98)).sheets, 0),
    LONG,
  )
  test.concurrent(
    `page ${slower} × slower: so it does when the page hears of one move only`,
    async () => comes((await drag(slower, FLICK.slice(-1), 98)).sheets, 0),
    LONG,
  )
  for (const [lifts, moves] of [
    ["lifts", FLICK],
    ["twitches as it lifts", [...FLICK, [396, 100]]],
  ] as const)
    test.concurrent(
      `page ${slower} × slower: a finger that rested, and ${lifts}, leaves the sheet open`,
      async () => {
        const { sheets, top } = await drag(slower, moves, 398)
        // Back where it was: one on its way out never is.
        await comes(top, 84)
        expect(await sheets()).toBe(1)
      },
      LONG,
    )
}
