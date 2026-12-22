import { describe, expect, it } from "vitest"
import { findGroupMentionTokens, findHashtags, findSkillTokens, quoteSkillMentions, inertImports } from "./mentions.ts"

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

describe("imports of files outside the folder", () => {
  const inert = (text: string) => inertImports(text) !== text

  it("become plain text, however they are written", () => {
    for (const text of [
      "@~/.ssh/config",
      "see @~/private/a.md now",
      "@../../other/notes.md",
      "@./../x",
      "@a/b/../../../x",
      "@a\\ b/../../x",
      "@/etc/passwd",
      "@C:/Users/me/a.md",
      "@C:\\Users\\me",
      '@"~/my notes/a.md"',
      "@.env",
      "**@~/x**",
      "> @~/x",
      "(@~/x)",
      "|@~/x|",
      "_@~/x_",
      "@[notes](~/x.md)",
      "@server:file://x",
      "@ok @~/x",
      "\u3000@~/x",
    ])
      expect(inert(text), text).toBe(true)
    expect(inertImports("a @~/x")).toBe("a @ ~/x")
    expect(inertImports(inertImports("a @~/x"))).toBe("a @ ~/x")
  })

  it("leaves handles, emails, packages, decorators and paths inside the folder alone", () => {
    for (const text of [
      "@ann_lee, ask @ben.",
      "ask @ben...",
      "mail a.b+c@x.io or git@github.com:a/b.git",
      "https://x.io/@ann/a",
      'import { x } from "@effect/sql-pg"',
      "npm i @scope/pkg@1.2.3",
      "@Component({ a: 1 })\n@app.route",
      " * @param x - y",
      "@everyone: hi",
      "@docs/style.md",
      "a @ b",
    ])
      expect(inertImports(text), text).toBe(text)
  })

  it("takes a hostile text quickly", () => {
    const started = performance.now()
    inertImports("@".repeat(200_000))
    inertImports("@a/".repeat(100_000))
    inertImports(`${"@a".repeat(100_000)}..`)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})
