import { expect, test } from "one/test"
import { swipeEnd, swipeTo } from "../src/features/shell/swipe.ts"

test("a row follows the finger 1:1, then resists; a read chat has nothing to swipe toward the end", () => {
  expect([swipeTo(50, true), swipeTo(-100, true)]).toEqual([50, -100])
  expect(swipeTo(136, true)).toBe(106)
  expect(swipeTo(-192, true)).toBe(-162)
  expect(swipeTo(50, false)).toBe(0)
})

test("letting go reads it, opens its buttons, or shuts it; a flick needs less way", () => {
  expect(swipeEnd(72, 0)).toBe("read")
  expect(swipeEnd(60, 0)).toBe("shut")
  expect(swipeEnd(-80, 0)).toBe("open")
  expect(swipeEnd(-40, 0)).toBe("shut")
  expect(swipeEnd(-40, -400)).toBe("open")
  expect(swipeEnd(-120, 900)).toBe("shut")
})
