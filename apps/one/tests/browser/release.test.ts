import { afterAll, expect, test } from "bun:test"
import { comes, open, sleep, stop } from "./app.ts"

afterAll(stop)
const LONG = 30_000
/** Long enough for a sheet to come or go. */
const SHEET = 900

/** Drags the open sheet down by its list, 90 px in a moment, rests for `ms`, and lets go with a twitch. */
const drag = async (ms: number) => {
  const app = await open("/kit", 390, 844)
  const surfaces = () => app.read<number>('return document.querySelectorAll("[data-surface]").length')
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", y = 0) =>
    app.view.cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 195, y }] })
  await app.tap("Long sheet")
  await comes(surfaces, 1)
  await sleep(SHEET)
  await touch("touchStart", 500)
  for (let y = 520; y <= 640; y += 20) await touch("touchMove", y)
  await sleep(ms)
  await touch("touchMove", 644)
  await touch("touchEnd")
  await sleep(SHEET)
  return surfaces()
}

test("a sheet let go in full flight closes", async () => expect(await drag(0)).toBe(0), LONG)

test(
  "a finger that rested, and twitches as it lifts, leaves the sheet open",
  async () => expect(await drag(300)).toBe(1),
  LONG,
)
