import { expect, test } from "one/test"
import { foreign } from "../src/ui/own.tsx"

test("a name wholly in the other script keeps its own direction; a sentence of the app's that has one doesn't turn", () => {
  expect(foreign("Team v2.", true)).toBe(true)
  expect(foreign("🏠 Family (old)", true)).toBe(true)
  expect(foreign("نواة!", true)).toBe(false)
  expect(foreign("Hussein يكتب…", true)).toBe(false)
  // Nothing to turn: a number, an emoji.
  expect(foreign("12:30", true)).toBe(false)
  expect(foreign("👍", true)).toBe(false)
  expect(foreign("العائلة!", false)).toBe(true)
  expect(foreign("Hello.", false)).toBe(false)
  expect(foreign("Chat with حسين.", false)).toBe(false)
})
