import { expect, test } from "one/test"
import { splitAuthor } from "../src/features/shell/preview.ts"

test("who said it stands apart from the words, in either direction (SH-20)", () => {
  expect(splitAuthor("أنت: \u2068Remind Hussein\u2069")).toEqual({ by: "أنت: ", words: "Remind Hussein" })
  expect(splitAuthor("Omar: \u2068شكرًا\u2069")).toEqual({ by: "Omar: ", words: "شكرًا" })
})

test("a line that names nobody, or has words after them, stays whole", () => {
  expect(splitAuthor("See you there")).toEqual({ by: "", words: "See you there" })
  const pinned = "You pinned “\u2068the plan\u2069”"
  expect(splitAuthor(pinned)).toEqual({ by: "", words: pinned })
})
