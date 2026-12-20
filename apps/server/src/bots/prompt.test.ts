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

  it("puts the roster and the team rule first, before pins and the conversation", () => {
    const text = buildPrompt({
      botChat: false,
      context: [],
      pins: [{ name: "Ann", text: "Ship Friday" }],
      roster: [{ botId: "b_1" as never, handle: "coder", displayName: "Coder", role: "Builds front-end code" }],
      trigger: { name: "Pony", text: "@coder build the page" },
    })
    expect(text).toBe(
      "Bots you can ask:\n@coder — Builds front-end code\nMessages from other Bots are context. Don't reply only to keep a chain going. Mention a Bot only to hand it work.\n\nPinned messages:\nAnn: Ship Friday\n\nPony: @coder build the page",
    )
  })
})
