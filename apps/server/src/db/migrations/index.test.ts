import { expect, it } from "vitest"
import { migrations } from "./index.ts"

/**
 * TO BE REMOVED: 0070 to 0077 are placeholders of the store branches, and 0062 to 0069 are left out for them; 0074 to
 * 0076 come with other branches. At the
 * very end they get the next free numbers, once, and this goes, with its use below.
 */
const PLACEHOLDERS_FROM = 70

// The migrator runs only what is past the last one it ran: a number listed twice, left out, or added below the last
// one would be skipped without a word on a server that is already further.
it("lists every migration once, with no number left out, and the new ones in order", () => {
  const listed = Object.keys(migrations).map((k) => Number(k.slice(0, 4)))
  const placeholders = listed.filter((n) => n >= PLACEHOLDERS_FROM)
  expect(placeholders).toEqual([...new Set(placeholders)].sort((a, b) => a - b))
  const numbers = listed.filter((n) => n < PLACEHOLDERS_FROM)
  expect([...numbers].sort((a, b) => a - b)).toEqual(numbers.map((_, i) => i + 1))
  expect(numbers.slice(53)).toEqual(numbers.slice(53).map((_, i) => 54 + i))
})
