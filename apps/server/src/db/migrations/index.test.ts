import { expect, it } from "vitest"
import { migrations } from "./index.ts"

// The migrator runs only what is past the last one it ran: a number listed twice, left out, or added below the last
// one would be skipped without a word on a server that is already further.
/** Taken by branches that aren't merged. Whoever merges gives theirs the next free number and takes it out of here. */
const RESERVED = [62, 63, 64, 65, 66, 67, 68, 69, 70, 71]

it("lists every migration once, with no number left out, and the new ones in order", () => {
  const listed = Object.keys(migrations).map((k) => Number(k.slice(0, 4)))
  expect(listed.filter((n) => RESERVED.includes(n))).toEqual([])
  const numbers = [...listed.filter((n) => n < 62), ...RESERVED, ...listed.filter((n) => n >= 62)]
  expect([...numbers].sort((a, b) => a - b)).toEqual(numbers.map((_, i) => i + 1))
  expect(numbers.slice(53)).toEqual(numbers.slice(53).map((_, i) => 54 + i))
})
