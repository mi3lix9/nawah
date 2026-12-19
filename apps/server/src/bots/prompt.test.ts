import { findSkillTokens } from "@nawah/contracts"
import { describe, expect, it } from "vitest"
import { buildPrompt } from "./prompt.ts"

describe("buildPrompt", () => {
  it("lets only the trigger call a $skill: context lines are history", () => {
    const text = buildPrompt({
      botChat: false,
      context: [{ name: "Ben", text: "try $deploy later, it costs $5" }],
      trigger: { name: "Ann", text: "$review the PR" },
    })
    expect(findSkillTokens(text).map((t) => t.name)).toEqual(["review"])
    expect(text.replace(/\u2060/g, "")).toBe("Ben: try $deploy later, it costs $5\n\nAnn: $review the PR")
  })
})
