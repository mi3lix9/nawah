import { DEFAULT_GATES, findSkillTokens } from "@nawah/contracts"
import { describe, expect, it } from "vitest"
import { buildPrompt, gatesLine, inertImports, turnText, withGates } from "./prompt.ts"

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

describe("gatesLine", () => {
  const never = {
    sendOutside: "never",
    outsideCode: "never",
    promise: "never",
    spend: "never",
    proactivePost: "never",
  } as const

  it("asks always before promises and spending, and when unsure about every gate at unsure", () => {
    expect(gatesLine(DEFAULT_GATES)).toBe(
      "Always ask your owner with approvals_request before promising a date, a price or a feature or spending money. " +
        "Ask your owner first with approvals_request when you aren't sure about replying to an outside person (your reply leaves Nawah through a Connection).",
    )
    const line = gatesLine({ ...never, promise: "unsure", proactivePost: "unsure", spend: "always" })
    expect(line).toMatch(/^Always ask .* before spending money\. /)
    expect(line).toContain(
      "when you aren't sure about promising a date, a price or a feature, or posting in a Group room",
    )
  })

  it("says nothing for gates the server holds itself (always) or that never ask", () => {
    expect(gatesLine(never)).toBe("")
    expect(gatesLine({ ...never, sendOutside: "always", outsideCode: "always", proactivePost: "always" })).toBe("")
    expect(withGates("ann: hi", never)).toBe("ann: hi")
    expect(withGates("ann: hi", DEFAULT_GATES)).toBe(`ann: hi\n\n${gatesLine(DEFAULT_GATES)}`)
  })
})

describe("imports of files with @", () => {
  it("are inert when they lead out of the folder, however they are written", () => {
    for (const text of [
      "@~/.ssh/config",
      "@../../other/notes.md",
      "@a/b/../../../x",
      "@a\\ b/../../x",
      "@/etc/passwd",
      "@C:/Users/me/a.md",
      '@"~/my notes/a.md"',
      "@.env",
      "**@~/x**",
      "> @~/x",
      "(@~/x)",
      "@[notes](~/x.md)",
      "@server:file://x",
      "\u3000@~/x",
    ])
      expect(inertImports(text), text).toMatch(/@ /)
    expect(inertImports("see @~/x, @/y")).toBe("see @ ~/x, @ /y")
    expect(inertImports("see @ ~/x")).toBe("see @ ~/x")
  })

  it("leaves people, Bots, emails, links, packages and code alone", () => {
    for (const text of [
      "@ann_lee, ask @ben... or @Design Team: hi",
      "@everyone: hi",
      "mail a.b+c@x.io or git@github.com:a/b.git",
      "https://x.io/@ann/a",
      "npm i @scope/pkg@1.2.3",
      "@Component({ a: 1 }) @app.route",
      " * @param x - y",
      "@docs/style.md",
      "a @ b",
    ])
      expect(inertImports(text), text).toBe(text)
  })

  it("takes a hostile text quickly", () => {
    const started = performance.now()
    for (const text of ["@".repeat(200_000), "@a/".repeat(100_000), `${"@a".repeat(100_000)}/..`]) inertImports(text)
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it("only what the owner typed keeps them, whatever stands around it", () => {
    const text = buildPrompt({
      botChat: false,
      context: [{ name: "Eve @~/1 x", text: "@~/2" }],
      trigger: { name: "Ann @~/3 x", text: "read\n@~/mine" },
      pins: [{ name: "Eve", text: "@~/4" }],
      roster: [{ botId: "b_1" as never, handle: "bo", displayName: "Bo", role: "Knows @~/5" }],
    })
    const sent = turnText(text, "read\n@~/mine", DEFAULT_GATES)
    expect(sent.match(/@~\S*/g)).toEqual(["@~/mine"])
    expect(sent).toContain("@bo — Knows @ ~/5")
    expect(turnText(text, null, DEFAULT_GATES)).not.toContain("@~")
    // A text that isn't at the end is nobody's own.
    expect(turnText(`${text}!`, "read\n@~/mine", DEFAULT_GATES)).not.toContain("@~")
  })
})
