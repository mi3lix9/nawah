import { describe, expect, it } from "@effect/vitest"
import { githubFolderLink, parseGithubLink } from "./githubLink.ts"
import { importTemplate } from "./import.ts"
import { NAWAH_TEMPLATES } from "./nawah.ts"
import { readPackage, verifyPackage } from "./read.ts"
import { scanPackage } from "./scan/index.ts"
import { exampleFiles } from "./testing.ts"

describe("importTemplate", () => {
  const read = readPackage(exampleFiles())

  it("reads a downloaded package, and refuses one with a skill that would leave its folder", () => {
    expect(importTemplate(JSON.stringify(read.package)).digest).toBe(read.digest)
    const sly = JSON.parse(JSON.stringify(read.package))
    sly.skills[0].files[0].path = "../../.bashrc"
    expect(importTemplate(JSON.stringify(sly))).toMatchObject({ package: null, findings: [{ level: "error" }] })
  })

  it("scans a package like a folder", () => {
    const text = JSON.stringify({ ...read.package, soul: `key ghp_${"x7Kd92LmQz41RtVb83"}${"NcWp05YhGs6JfEuAo2"}` })
    expect(importTemplate(text).findings).toMatchObject([{ level: "error", rule: "secret" }])
  })

  it("reads a folder, also inside another one, and a Grok-style file", () => {
    expect(importTemplate(exampleFiles().map((f) => ({ ...f, path: `bots/triager/${f.path}` }))).digest).toBe(
      read.digest,
    )
    const yaml = "id: a\nname: Sorter\njob: Sort the mail\nskills: []\n"
    expect(importTemplate(yaml).package).toMatchObject({ name: "Sorter" })
    expect(importTemplate([{ path: "x/template.yaml", text: yaml }]).package).toMatchObject({ name: "Sorter" })
  })

  it("says what is wrong with anything else", () => {
    for (const bad of ["", "hello", "[]", "null", "{}", "{", "- a", exampleFiles()[0]!]) {
      const read = importTemplate(typeof bad === "string" ? bad : [bad])
      expect([read.package, read.findings[0]?.level]).toEqual([null, "error"])
    }
  })
})

describe("GitHub links", () => {
  it("reads repositories and folders", () => {
    const cases: ReadonlyArray<readonly [string, ReturnType<typeof parseGithubLink>]> = [
      ["example/bots", { repository: "example/bots", tree: null }],
      [" https://github.com/example/bots.git ", { repository: "example/bots", tree: null }],
      ["github.com/example/bots/", { repository: "example/bots", tree: null }],
      ["https://github.com/example/bots/tree/main/a%20b/c/", { repository: "example/bots", tree: "main/a b/c" }],
      ["https://github.com/example/bots/blob/main/a/nawah-bot.json", { repository: "example/bots", tree: "main/a" }],
      ["https://github.com/example/bots/blob/main/nawah-bot.json", { repository: "example/bots", tree: "main" }],
    ]
    for (const [link, wanted] of cases) expect(parseGithubLink(link), link).toEqual(wanted)
  })

  it("refuses everything else", () => {
    for (const link of [
      "",
      "example",
      "a/b/c",
      "http://github.com/example/bots",
      "https://github.com.evil.dev/example/bots",
      "https://gist.github.com/example/bots",
      "https://evil@github.com/example/bots",
      "https://github.com:444/example/bots",
      "https://github.com/example/bots/pull/3",
      "https://github.com/example/..",
      "https://github.com/example/bots/tree/%zz",
    ])
      expect(parseGithubLink(link), link).toBeNull()
  })

  it("makes a folder's link", () => {
    expect(githubFolderLink("a/b", "main", "x y/#z")).toBe("https://github.com/a/b/tree/main/x%20y/%23z")
    expect(githubFolderLink("a/b", "main", "")).toBe("https://github.com/a/b/tree/main")
  })
})

it("Nawah's own templates are valid and have nothing to warn about", () => {
  expect(NAWAH_TEMPLATES.map((t) => t.id)).toEqual(["assistant", "coder", "reviewer", "writer"])
  for (const t of NAWAH_TEMPLATES) {
    expect(verifyPackage(t.package, t.digest)).toEqual(t.package)
    expect(scanPackage(t.package)).toEqual([])
  }
})
