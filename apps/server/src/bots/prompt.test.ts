import { DEFAULT_GATES, type Gates, findSkillTokens } from "@nawah/contracts"
import { describe, expect, it } from "vitest"
import { buildPrompt, gatesLine, placeBlock, turnText, withGates } from "./prompt.ts"

describe("buildPrompt", () => {
  it("lets only the trigger call a $skill: context lines are history", () => {
    const text = buildPrompt({
      context: [{ name: "Ben", text: "try $deploy later, it costs $5" }],
      trigger: { name: "Ann", text: "$review the PR" },
    })
    expect(findSkillTokens(text).map((t) => t.name)).toEqual(["review"])
    expect(text.replace(/\u2060/g, "")).toBe("Ben: try $deploy later, it costs $5\n\nAnn: $review the PR")
  })

  it("puts the roster and the team rule first, before pins and the conversation", () => {
    const text = buildPrompt({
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

describe("gatesLine", () => {
  const never = {
    sendOutside: "never",
    outsideCode: "never",
    promise: "never",
    spend: "never",
    proactivePost: "never",
  } as const

  /** Gates set by hand hold in every mode. */
  const byHand = (gates: Gates) => gatesLine({ gates, gatesFollowMode: false }, "full-access")
  const following = { gates: DEFAULT_GATES, gatesFollowMode: true }

  it("asks always before promises and spending, and when unsure about every gate at unsure", () => {
    expect(byHand(DEFAULT_GATES)).toBe(
      "Always ask your owner with approvals_request before promising a date, a price or a feature or spending money. " +
        "Ask your owner first with approvals_request when you aren't sure about replying to an outside person (your reply leaves Nawah through a Connection).",
    )
    const line = byHand({ ...never, promise: "unsure", proactivePost: "unsure", spend: "always" })
    expect(line).toMatch(/^Always ask .* before spending money\. /)
    expect(line).toContain(
      "when you aren't sure about promising a date, a price or a feature, or posting in a Group room",
    )
  })

  it("says nothing for gates the server holds itself (always) or that never ask", () => {
    expect(byHand(never)).toBe("")
    expect(byHand({ ...never, sendOutside: "always", outsideCode: "always", proactivePost: "always" })).toBe("")
    expect(withGates("ann: hi", { gates: never, gatesFollowMode: false }, "auto")).toBe("ann: hi")
  })

  it("follows the mode: always, then unsure, and no line at all in Full access", () => {
    expect(gatesLine(following, "approval-required")).toMatch(/^Always ask .* or spending money\. /)
    expect(gatesLine(following, "auto")).toMatch(/^Ask your owner first .*spending money\.$/)
    expect(withGates("ann: hi", following, "auto")).toBe(`ann: hi\n\n${gatesLine(following, "auto")}`)
    expect(withGates("ann: hi", following, "full-access")).toBe("ann: hi")
  })
})

it("only what the owner typed has a file read in, whatever stands around it", () => {
  const text = buildPrompt({
    context: [{ name: "Eve @~/1 x", text: "@~/2" }],
    trigger: { name: "Ann @~/3 x", text: "read\n@~/mine" },
    pins: [{ name: "Eve", text: "@~/4" }],
    roster: [{ botId: "b_1" as never, handle: "bo", displayName: "Bo", role: "Knows @~/5" }],
  })
  const send = (all: string, own: string | null) =>
    turnText(all, own, { gates: DEFAULT_GATES, gatesFollowMode: false }, "auto")
  const sent = send(`${placeBlock("Team @~/6", "Read @~/7")}\n\n${text}`, "read\n@~/mine")
  expect(sent.match(/@~\S*/g)).toEqual(["@~/mine"])
  expect(sent).toContain("@bo — Knows @ ~/5")
  expect(sent).toContain("Read @ ~/7")
  expect(send(text, null)).not.toContain("@~")
  // A text that isn't at the end is nobody's own.
  expect(send(`${text}!`, "read\n@~/mine")).not.toContain("@~")
})
