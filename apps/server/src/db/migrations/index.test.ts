import { expect, it } from "vitest"
import { migrations } from "./index.ts"

// The migrator runs only what is past the last one it ran: a number listed twice, left out, or added below the last
// one would be skipped without a word on a server that is already further.
it("lists every migration once, with no number left out, and the new ones in order", () => {
  // Numbers other open branches hold. Delete this line when 0073 gets its place in line at the merge.
  const held = new Set(Array.from({ length: 11 }, (_, i) => 62 + i))
  const listed = Object.keys(migrations).map((k) => Number(k.slice(0, 4)))
  const numbers = [...listed.filter((n) => n <= 61), ...held, ...listed.filter((n) => n > 61)]
  expect([...numbers].sort((a, b) => a - b)).toEqual(numbers.map((_, i) => i + 1))
  expect(numbers.slice(53)).toEqual(numbers.slice(53).map((_, i) => 54 + i))
})
