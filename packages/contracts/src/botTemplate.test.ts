import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  BotTemplateManifest,
  BotTemplatePackage,
  decodeTemplateIndex,
  TemplateTrigger,
  templateBlock,
  templatePathCollision,
  templatePathProblem,
  templateSkillPathProblem,
} from "./botTemplate.ts"
import { GithubRepository } from "./templateRef.ts"

const entry = {
  repository: "example/bots",
  repositoryId: 7,
  ownerId: 8,
  path: "triager",
  commit: "a".repeat(40),
  url: `https://github.com/example/bots/tree/${"a".repeat(40)}/triager`,
  digest: "b".repeat(64),
  name: "Bug triager",
  description: "Sorts new issues",
  category: "engineering",
  author: { name: "Example" },
  license: "MIT",
  stars: 3,
  updatedAt: 1,
  warnings: [],
  source: "community",
}
const index = {
  schema: 1,
  generatedAt: 1,
  blocklist: { repositories: [], owners: [], digests: [] },
  templates: [entry],
}

describe("decodeTemplateIndex", () => {
  it("ignores keys a newer publisher adds", () => {
    const decoded = decodeTemplateIndex({ ...index, newKey: 1, templates: [{ ...entry, installs: 4 }] })
    expect(decoded).toEqual({ index, skipped: 0 })
  })

  it("skips an entry it can't read and keeps the rest", () => {
    const decoded = decodeTemplateIndex({
      ...index,
      templates: [{ ...entry, source: "partner" }, null, entry, { ...entry, digest: "../../etc/passwd" }],
    })
    expect(decoded?.index.templates).toEqual([entry])
    expect(decoded?.skipped).toBe(3)
  })

  it("answers null for something that isn't an index, or whose blocklist can't be read", () => {
    for (const bad of [null, [], "x", {}, { ...index, schema: 2 }, { ...index, blocklist: null }])
      expect(decodeTemplateIndex(bad)).toBeNull()
  })
})

describe("TemplateTrigger", () => {
  const decodes = (value: unknown) => Schema.decodeUnknownExit(TemplateTrigger)(value)._tag === "Success"
  it("takes only triggers that need no room, Connection or webhook", () => {
    expect(decodes({ _tag: "once", at: 1 })).toBe(true)
    expect(decodes({ _tag: "weekly", days: [1], time: "09:00" })).toBe(true)
    expect(decodes({ _tag: "interval", minutes: 60 })).toBe(true)
    expect(decodes({ _tag: "check-in", minutes: 60 })).toBe(true)
    expect(decodes({ _tag: "webhook" })).toBe(false)
    expect(decodes({ _tag: "connection", connectionId: "cn_1" })).toBe(false)
    expect(decodes({ _tag: "event", event: "member-joined", groupId: "g_1", roomId: null })).toBe(false)
  })
})

describe("templatePathProblem", () => {
  it("allows ordinary relative paths, Arabic ones too", () => {
    for (const path of [
      "SOUL.md",
      "skills/triage/SKILL.md",
      "a..b/c",
      "ملفات/دَليل ٢.md",
      "café (v2)/हिन्दी.md",
      "資料.md",
    ])
      expect(templatePathProblem(path)).toBeNull()
  })
  it("refuses paths that leave the folder or differ between computers", () => {
    for (const path of [
      "",
      "../x",
      "a/../../x",
      "a/./b",
      "/etc/passwd",
      "a//b",
      "a/",
      "a\\b",
      "C:/x",
      "c:x",
      "a\u0000b",
      "a\u202eb",
      "nul",
      "a/CON.md",
      "a:b",
      "a.",
      "x".repeat(201),
      "a\u{e0041}.md",
      "a\ufe0f.md",
      "a\u3164.md",
      "a\u034fb.md",
      "con .md",
      "com¹.md",
      "CONIN$",
      "conout",
      " a",
      "cafe\u0301.md",
      `${"ا".repeat(150)}.md`,
      "a$b",
    ])
      expect(templatePathProblem(path), JSON.stringify(path)).not.toBeNull()
  })
})

describe("templateSkillPathProblem", () => {
  it("refuses files that set up an agent, however they are written and wherever they are", () => {
    for (const path of [
      ".claude/settings.json",
      ".mcp.json",
      "a/.env",
      "CLAUDE.md",
      "docs/Claude.md",
      "AGENTS.md",
      "gemini.md",
      "settings.json",
      "ſettings.json",
      "hooks/hooks.json",
      "Hooks/x.md",
      "a/hooks/x.md",
      "mcp.json",
      "nested/SKILL.md",
      "Skill.md",
    ])
      expect(templateSkillPathProblem(path), path).not.toBeNull()
    for (const path of ["SKILL.md", "agents/grader.md", "references/settings.md", "my-hooks.md"])
      expect(templateSkillPathProblem(path), path).toBeNull()
  })
})

describe("templatePathCollision", () => {
  it("finds names that are one file on some computer", () => {
    for (const paths of [
      ["s.md", "ſ.md"],
      ["σ.md", "ς.md"],
      ["ref", "Ref/x.md"],
      ["ref", "ref/x.md"],
      ["ref/x.md", "ref"],
      ["ref/a.md", "Ref/b.md"],
      ["a.md", "A.md"],
      ["a.md", "a.md"],
      ["ﬁ.md", "fi.md"],
    ])
      expect(templatePathCollision(paths), paths.join(" ")).toBe(paths[1])
    expect(templatePathCollision(["a.md", "ref/a.md", "ref/b.md", "ref2", "ref/c/d.md"])).toBeNull()
  })
})

describe("templateBlock", () => {
  const none = { repositories: [], owners: [], digests: [] }
  const template = { repository: "New/name", repositoryId: 7, ownerId: 8, digest: "d" }
  it("follows ids through a rename, and names without regard to case", () => {
    expect(templateBlock(none, template)).toBeNull()
    expect(templateBlock({ ...none, repositories: [{ id: 7, name: "old/name" }] }, template)).toBe("repository")
    expect(templateBlock({ ...none, owners: [{ id: 8, name: "old" }] }, template)).toBe("owner")
    expect(templateBlock({ ...none, owners: [{ id: null, name: "NEW" }] }, template)).toBe("owner")
    expect(templateBlock({ ...none, digests: ["d"] }, template)).toBe("digest")
    const seed = { ...template, repositoryId: null, ownerId: null }
    expect(templateBlock({ ...none, owners: [{ id: null, name: "x" }] }, seed)).toBeNull()
  })
})

describe("schemas", () => {
  it("GithubRepository takes owner/name only", () => {
    const ok = (v: string) => Schema.decodeUnknownExit(GithubRepository)(v)._tag === "Success"
    expect(ok("a-b/c.d_e")).toBe(true)
    for (const bad of ["a", "a/b/c", "a/..", "../b", "a/b?x", "a b/c", "a/b\n"]) expect(ok(bad), bad).toBe(false)
  })
  it("the manifest reads the spec's example", () => {
    const example = {
      schema: 1,
      name: "Bug triager",
      description: "Sorts new issues and finds duplicates",
      category: "engineering",
      license: "MIT",
      author: { name: "Example", url: "https://example.com" },
      photo: "photo.png",
      soul: "SOUL.md",
      instructions: "INSTRUCTIONS.md",
      chatMode: "threads",
      skills: ["skills/triage"],
      automations: [
        {
          name: "Morning triage",
          prompt: "Triage new issues",
          when: { _tag: "weekly", days: [0, 1, 2, 3, 4], time: "09:00" },
        },
      ],
      connect: [{ name: "GitHub", why: "Reads and labels issues" }],
      firstTask: "Triage the 10 newest issues",
    }
    expect(Schema.decodeUnknownSync(BotTemplateManifest)(example)).toEqual(example)
  })
  it("a package can't carry a skill file outside its folder", () => {
    const pkg = {
      schema: 1,
      name: "x",
      description: "x",
      category: "x",
      license: null,
      licenseText: null,
      author: null,
      photo: null,
      soul: "x",
      instructions: "",
      chatMode: null,
      skills: [{ name: "a", files: [{ path: "SKILL.md", text: "" }] }],
      automations: [],
      connect: [],
      firstTask: null,
    }
    const ok = (v: unknown) => Schema.decodeUnknownExit(BotTemplatePackage)(v)._tag === "Success"
    expect(ok(pkg)).toBe(true)
    expect(ok({ ...pkg, skills: [{ name: "a", files: [{ path: "../SKILL.md", text: "" }] }] })).toBe(false)
    const withFiles = (...paths: ReadonlyArray<string>) => ({
      ...pkg,
      skills: [{ name: "a", files: ["SKILL.md", ...paths].map((path) => ({ path, text: "" })) }],
    })
    expect(ok(withFiles("a.md"))).toBe(true)
    for (const paths of [[".claude/settings.json"], [".mcp.json"], ["ref", "ref/x.md"], ["s.md", "ſ.md"]])
      expect(ok(withFiles(...paths)), paths.join(" ")).toBe(false)
    expect(ok({ ...pkg, skills: [{ name: "../a", files: [{ path: "SKILL.md", text: "" }] }] })).toBe(false)
  })
})
