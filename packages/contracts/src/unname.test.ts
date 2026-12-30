import { expect, it } from "vitest"
import { unname } from "./mentions.ts"

it("a mention of someone who is gone loses the handle, and what stands behind it moves along", () => {
  const body = "hi @ann and @ben, @ann 🎉"
  const at = (word: string, from = 0) => {
    const start = body.indexOf(word, from)
    return { start, end: start + word.length }
  }
  const text = unname(
    {
      body,
      mentions: [
        { memberId: "p_ben", ...at("@ben") },
        { memberId: "p_ann", ...at("@ann", 10) },
        { memberId: "p_ann", ...at("@ann") },
      ],
      stickers: [{ stickerId: "st_1", ...at("🎉") }],
    },
    "p_ann",
  )
  expect(text.body).toBe("hi @deleted_account and @ben, @deleted_account 🎉")
  const shown = [...text.mentions, ...text.stickers].map((s) => text.body.slice(s.start, s.end))
  expect(shown).toEqual(["@ben", "@deleted_account", "@deleted_account", "🎉"])
})
