import { expect, test } from "one/test"
import { averageOf, overWallpaper } from "../src/app/ground.ts"

test("the window's color is the average of the wallpaper's, or the page's where there is none", () => {
  expect(averageOf("linear-gradient(45deg, #000000, #ff8040)", "#ffffff")).toBe("#804020")
  expect(averageOf("#d5ddc1", "#ffffff")).toBe("#d5ddc1")
  expect(averageOf("none", "#ffffff")).toBe("#ffffff")
  expect(averageOf(undefined, "#0a0a0a")).toBe("#0a0a0a")
})

test("a conversation stands on the wallpaper, a list or a page does not", () => {
  for (const path of ["/c/c_1", "/t/m_1", "/ch/ch_1", "/feed/ch_1", "/g/g_1/r/r_1", "/g/g_1/ch/ch_1"])
    expect(overWallpaper(path)).toBe(true)
  for (const path of ["/", "/feed", "/contacts", "/settings/theme", "/g/g_1", "/g/g_1/settings/rooms/r_1"])
    expect(overWallpaper(path)).toBe(false)
})
