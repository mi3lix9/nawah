import { expect, test } from "one/test"
import { folderStep } from "../src/features/folders/step.ts"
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

test("a swipe over the Folder tabs goes to the next one toward the start, the one before toward the end", () => {
  expect([folderStep(-80, 0), folderStep(80, 0)]).toEqual([1, -1])
  expect([folderStep(-30, -500), folderStep(-30, 0), folderStep(-10, -900)]).toEqual([1, 0, 0])
})
