import { expect, it } from "vitest"
import { migrations } from "./index.ts"

/** Numbers of branches that aren't merged yet. A merge that renumbers a migration takes them out of here. */
const HELD = [62, 63, 64, 65, 66, 67, 68, 69, 70]

// The migrator runs only what is past the last one it ran: a number listed twice, left out, or added below the last
// one would be skipped without a word on a server that is already further.
it("lists every migration once, with no number left out, and the new ones in order", () => {
  const numbers = Object.keys(migrations).map((k) => Number(k.slice(0, 4)))
  expect([...numbers, ...HELD].sort((a, b) => a - b)).toEqual([...numbers, ...HELD].map((_, i) => i + 1))
  expect(numbers.slice(53)).toEqual(numbers.slice(53).toSorted((a, b) => a - b))
})
