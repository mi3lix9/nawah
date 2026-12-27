import { expect, test } from "one/test"
import { releaseOf, slideOf } from "../src/features/conversation/attach/press.ts"

test("a tap records on, a short hold says so, a longer one is sent as it is let go", () => {
  expect(releaseOf(120)).toBe("record on")
  expect(releaseOf(600)).toBe("too short")
  expect(releaseOf(4000)).toBe("send")
})

test("a slide toward the start cancels and one up locks; a small one does nothing", () => {
  expect(slideOf(20, 10)).toBe("hold")
  expect(slideOf(95, 10)).toBe("cancel")
  expect(slideOf(10, 80)).toBe("lock")
  expect(slideOf(-200, 0)).toBe("hold")
})
