import { describe, expect, it } from "vitest"
import { applySkill, roomLinkCandidates, skillCandidates, skillQuery } from "./compose.ts"

describe("skillQuery", () => {
  it("reads the $skill at the end of the draft, never money", () => {
    expect(skillQuery("run $rev")).toEqual({ query: "rev", start: 4 })
    expect(skillQuery("$")).toEqual({ query: "", start: 0 })
    expect(skillQuery("($Deploy:pr")).toEqual({ query: "deploy:pr", start: 1 })
    expect(skillQuery("costs $5")).toBeNull()
    expect(skillQuery("a$b")).toBeNull()
    expect(skillQuery("$review ")).toBeNull()
  })
})

describe("skillCandidates", () => {
  const s = (name: string) => ({ botId: "b_1", botName: "Atlas", name, description: null })
  it("lists name matches before part matches, once each", () => {
    const all = [s("code-review"), s("review"), s("deploy"), s("review")]
    expect(skillCandidates(all, "rev").map((x) => x.name)).toEqual(["review", "code-review"])
    expect(skillCandidates(all, "").map((x) => x.name)).toEqual(["code-review", "review", "deploy"])
  })

  it("applySkill puts the name in place of the query", () => {
    expect(applySkill("please $rev", 7, "review")).toBe("please $review ")
  })
})

describe("roomLinkCandidates", () => {
  it("matches any word of the name, leaves this room out, at most 4", () => {
    const rooms = ["general", "Night shift", "design-reviews", "random", "x1", "x2", "x3", "x4"].map((name, i) => ({
      id: `r${i}`,
      name,
    }))
    expect(roomLinkCandidates(rooms, "shi", null).map((r) => r.name)).toEqual(["Night shift"])
    expect(roomLinkCandidates(rooms, "rev", null).map((r) => r.name)).toEqual(["design-reviews"])
    expect(roomLinkCandidates(rooms, "gen", "r0")).toEqual([])
    expect(roomLinkCandidates(rooms, "x", null)).toHaveLength(4)
  })
})
