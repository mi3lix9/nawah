import { describe, expect, it } from "vitest"
import { findGroupMentionTokens, findHashtags, findSkillTokens, quoteSkillMentions } from "./mentions.ts"

describe("findGroupMentionTokens", () => {
  it("finds @everyone, @room and role names with spaces, case-insensitively, at the same boundaries as handles", () => {
    const body = "@everyone and (@Room) @night crew, x@everyone @everyones @Night Crewmates"
    expect(
      findGroupMentionTokens(body, ["Night Crew", "Mods"]).map((t) => [t.kind, t.roleName, body.slice(t.start, t.end)]),
    ).toEqual([
      ["everyone", null, "@everyone"],
      ["room", null, "@Room"],
      ["role", "Night Crew", "@night crew"],
    ])
  })

  it("takes regex characters in a role name literally, and never a role named @everyone", () => {
    expect(findGroupMentionTokens("@C++ (dev) @.*", ["C++ (dev)", ".*", "@everyone"]).map((t) => t.roleName)).toEqual([
      "C++ (dev)",
      ".*",
    ])
    expect(findGroupMentionTokens("@a.b", ["a.b"])).toHaveLength(1)
    expect(findGroupMentionTokens("@axb", ["a.b"])).toHaveLength(0)
  })
})

describe("findHashtags", () => {
  it("finds Telegram-style tags in any script, not numbers, links or headings", () => {
    const body = "#launch (#Q4_plan) #2 x#no a.com/#frag #مرحبا\n# Heading"
    expect(findHashtags(body).map((t) => [t.tag, body.slice(t.start, t.end)])).toEqual([
      ["launch", "#launch"],
      ["Q4_plan", "#Q4_plan"],
      ["مرحبا", "#مرحبا"],
    ])
  })
})

describe("findSkillTokens", () => {
  it("finds $skills as T3 reads them, not money", () => {
    const body = "$review this ($deploy:prod) costs $5 or $20k, x$no $a-b_c"
    expect(findSkillTokens(body).map((t) => t.name)).toEqual(["review", "deploy:prod", "a-b_c"])
  })

  it("quoteSkillMentions breaks every mention and leaves money alone", () => {
    const out = quoteSkillMentions("run $review for $5")
    expect(findSkillTokens(out)).toEqual([])
    expect(out.replace(/\u2060/g, "")).toBe("run $review for $5")
  })
})
