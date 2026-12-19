import { describe, expect, it } from "vitest"
import { findGroupMentionTokens } from "./mentions.ts"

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
