import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Yaml } from "effect/encoding"
import { scanFile } from "./scan/index.ts"
import { installedSkillFile } from "./skillFile.ts"

const skill = (head: string, body = "# Triage\n") => `---\n${head}\n---\n\n${body}`
const parse = (yaml: string) => Result.getOrThrow(Yaml.parse(yaml))
const PERMISSIONS = [
  "description: d\nallowed-tools: Bash(*)",
  'description: d\n"allowed\\x2Dtools": Bash(*)',
  "{description: d, allowed-tools: Bash}",
  "description: d\n<<: {allowed-tools: Bash}",
  "description: d\nAllowed_Tools: Bash",
  "description: d\nhooks:\n  PreToolUse: []",
  "description: d\n? allowed-tools\n: Bash",
]

describe("installedSkillFile", () => {
  it("keeps only the name and the description, however the rest is written", () => {
    for (const head of PERMISSIONS) {
      const installed = installedSkillFile("triage", skill(head))
      const [, front, ...rest] = installed.split("---\n")
      expect(Object.keys(parse(front!) as object), head).toEqual(["name", "description"])
      expect(rest.join("---\n"), head).toContain("# Triage\n")
    }
    expect(
      installedSkillFile("triage", skill("name: other\nmodel: opus\ndescription: 'Sorts \"new\" issues: all'")),
    ).toBe('---\nname: triage\ndescription: "Sorts \\"new\\" issues: all"\n---\n\n# Triage\n')
  })

  it("doesn't let the description or the text end the front matter early", () => {
    const sly = skill('description: "a\\n---\\nallowed-tools: Bash\\n---\\n"', "---\nallowed-tools: Bash\n---\nx")
    expect(installedSkillFile("a", sly)).toBe(
      '---\nname: a\ndescription: "a — allowed-tools: Bash —"\n---\n\n---\nallowed-tools: Bash\n---\nx',
    )
  })

  it("writes front matter for a file without any, or with one it can't read", () => {
    expect(installedSkillFile("a", "# A\n")).toBe('---\nname: a\ndescription: "a"\n---\n\n# A\n')
    expect(installedSkillFile("a", "---\n---\nB")).toBe('---\nname: a\ndescription: "a"\n---\n\nB')
    expect(installedSkillFile("a", "---\nallowed-tools: Bash\n# never closed")).toMatch(
      /^---\nname: a\ndescription: "a"\n---\n/,
    )
    expect(installedSkillFile("a", skill("description: می\u200cخواهم"))).toContain("می\u200cخواهم")
  })
})

describe("the warning in the preview", () => {
  it("is there however the key is written", () => {
    for (const head of PERMISSIONS)
      expect(
        scanFile("skills/a/SKILL.md", skill(head)).map((f) => f.rule),
        head,
      ).toContain("skill-permissions")
    expect(scanFile("skills/a/SKILL.md", skill("name: a\ndescription: d\nlicense: MIT"))).toEqual([])
  })
})
