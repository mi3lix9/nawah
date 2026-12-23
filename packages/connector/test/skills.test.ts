import { describe, expect, it } from "@effect/vitest"
import type { TemplateSkill } from "@nawah/contracts"
import { Effect } from "effect"
import { link, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { writeBotFolder } from "../src/recipe.ts"
import { readSkill, SKILL_FOLDERS, skillPlace, SKILLS_FILE, syncSkills, writeAtomic } from "../src/skills.ts"

const skill = (name: string, files: Record<string, string> = {}): TemplateSkill => ({
  name,
  files: Object.entries({
    "SKILL.md": `---\nname: ${name}\ndescription: Do ${name}\n---\n\n# ${name}\n`,
    ...files,
  }).map(([path, text]) => ({ path, text })),
})

/** A test with a home of its own: the Bot's folder is `home/bots/pony`. */
const inFolder = (name: string, test: (dir: string, home: string) => Promise<void>) =>
  it.effect(name, () =>
    Effect.scoped(
      Effect.gen(function* () {
        const home = yield* Effect.acquireRelease(
          Effect.promise(() => mkdtemp(join(tmpdir(), "nawah-skills-"))),
          (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
        )
        const dir = join(home, "bots", "pony")
        yield* Effect.promise(async () => {
          await mkdir(dir, { recursive: true })
          await test(dir, home)
        })
      }),
    ),
  )
const put = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text)
}
const files = async (dir: string) =>
  (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((e) => !e.isDirectory())
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1))
    .sort()
const read = (...path: ReadonlyArray<string>) => readFile(join(...path), "utf8")

describe("writing a template's skills", () => {
  inFolder("puts them where the providers look, once, and again when they change", async (dir) => {
    const first = [skill("triage", { "references/labels.md": "bug\n" }), skill("label")]
    expect((await syncSkills(dir, first)).wrote).toBe(true)
    expect(await files(dir)).toEqual(
      [
        SKILLS_FILE,
        ...SKILL_FOLDERS.flatMap((f) => [
          `${f}/label/SKILL.md`,
          `${f}/triage/SKILL.md`,
          `${f}/triage/references/labels.md`,
        ]),
      ].sort(),
    )
    expect(await read(dir, ".agents/skills/triage/SKILL.md")).toBe(
      '---\nname: triage\ndescription: "Do triage"\n---\n\n# triage\n',
    )
    // The same list: what the owner edited stays, a file that is gone comes back.
    await writeFile(join(dir, ".claude/skills/label/SKILL.md"), "mine")
    expect((await syncSkills(dir, [...first].reverse())).wrote).toBe(false)
    expect(await read(dir, ".claude/skills/label/SKILL.md")).toBe("mine")
    await rm(join(dir, ".agents/skills/label/SKILL.md"))
    expect((await syncSkills(dir, first)).wrote).toBe(true)

    expect((await syncSkills(dir, [skill("triage", { references: "now a file\n" })])).wrote).toBe(true)
    expect(await files(dir)).toEqual(
      [SKILLS_FILE, ...SKILL_FOLDERS.flatMap((f) => [`${f}/triage/SKILL.md`, `${f}/triage/references`])].sort(),
    )
  })

  inFolder("removes only what it wrote", async (dir) => {
    await put(join(dir, ".claude/skills/own/SKILL.md"), "the owner's")
    await put(join(dir, ".claude/settings.json"), "{}")
    await syncSkills(dir, [skill("triage", { "a/b.md": "x" })])
    await put(join(dir, ".claude/skills/triage/a/notes.md"), "the Bot's own")
    expect((await syncSkills(dir, [])).wrote).toBe(true)
    expect(await files(dir)).toEqual([
      ".claude/settings.json",
      ".claude/skills/own/SKILL.md",
      ".claude/skills/triage/a/notes.md",
      SKILLS_FILE,
    ])
    expect((await syncSkills(dir, [])).wrote).toBe(false)
  })

  inFolder("leaves out a skill whose place is taken, says so once, and writes the others", async (dir) => {
    await put(join(dir, ".agents/skills/triage/SKILL.md"), "the owner's")
    const both = [skill("triage"), skill("label")]
    expect(await syncSkills(dir, both)).toEqual({
      wrote: true,
      skipped: { triage: "its folder has a file Nawah didn't write" },
    })
    expect((await syncSkills(dir, both)).skipped).toEqual({})
    expect(await read(dir, ".agents/skills/triage/SKILL.md")).toBe("the owner's")
    expect(await files(dir)).toEqual(
      [SKILLS_FILE, ".agents/skills/triage/SKILL.md", ...SKILL_FOLDERS.map((f) => `${f}/label/SKILL.md`)].sort(),
    )
    // Out of the way, it is written.
    await rm(join(dir, ".agents/skills/triage"), { recursive: true })
    await syncSkills(dir, both)
    expect(await read(dir, ".agents/skills/triage/SKILL.md")).toContain("# triage")
    expect((await syncSkills(dir, both)).wrote).toBe(false)
  })

  inFolder("a skill comes back beside a file the owner added to its folder", async (dir) => {
    await syncSkills(dir, [skill("triage")])
    await put(join(dir, ".claude/skills/triage/notes.md"), "mine")
    await syncSkills(dir, [])
    expect(await syncSkills(dir, [skill("triage")])).toEqual({ wrote: true, skipped: {} })
    expect(await read(dir, ".claude/skills/triage/notes.md")).toBe("mine")
    expect(await read(dir, ".claude/skills/triage/SKILL.md")).toContain("# triage")
  })

  inFolder("a name with another case is the same file where the computer says so", async (dir) => {
    await syncSkills(dir, [skill("triage", { "Ref.md": "1" })])
    // One file under two names, as on a disk that ignores case.
    for (const f of SKILL_FOLDERS) await link(join(dir, f, "triage/Ref.md"), join(dir, f, "triage/ref.md"))
    expect((await syncSkills(dir, [skill("triage", { "ref.md": "2" })])).skipped).toEqual({})
    expect(await read(dir, ".claude/skills/triage/ref.md")).toBe("2")
    // Two files on a disk that doesn't: the owner's isn't ours.
    await syncSkills(dir, [skill("triage", { "Ref.md": "1" })])
    await put(join(dir, ".claude/skills/triage/ref.md"), "mine")
    expect(Object.keys((await syncSkills(dir, [skill("triage", { "ref.md": "2" })])).skipped)).toEqual(["triage"])
    expect(await read(dir, ".claude/skills/triage/ref.md")).toBe("mine")
  })

  inFolder("no file is imported by another one's text", async (dir) => {
    await syncSkills(dir, [skill("triage", { "a.md": "@~/x", "b.py": "@~/x" })])
    expect(await read(dir, ".claude/skills/triage/a.md")).toBe("@ ~/x")
    expect(await read(dir, ".claude/skills/triage/b.py")).toBe("@~/x")
  })

  inFolder("nothing is written when a folder is a link as the file is opened", async (dir, home) => {
    await mkdir(join(home, "outside"))
    await symlink(join(home, "outside"), join(dir, "sub"))
    await expect(writeAtomic(dir, "sub/x.md", "x")).rejects.toThrow("replaced by a link")
    expect(await files(join(home, "outside"))).toEqual([])
  })

  inFolder("writes and removes nothing through a link", async (dir, home) => {
    const outside = join(home, "outside")
    await put(join(outside, "skills/triage/SKILL.md"), "keep")
    await symlink(outside, join(dir, ".claude"))
    expect(Object.keys((await syncSkills(dir, [skill("label")])).skipped)).toEqual(["label"])
    expect(await files(outside)).toEqual(["skills/triage/SKILL.md"])

    await rm(join(dir, ".claude"))
    await syncSkills(dir, [skill("triage")])
    await rm(join(dir, ".claude"), { recursive: true })
    await symlink(outside, join(dir, ".claude"))
    await syncSkills(dir, [])
    expect(await read(outside, "skills/triage/SKILL.md")).toBe("keep")

    // A file that became a link is replaced; what it points at isn't touched.
    await rm(join(dir, ".claude"))
    await syncSkills(dir, [skill("triage")])
    const target = join(home, "bashrc")
    await writeFile(target, "keep")
    await rm(join(dir, ".claude/skills/triage/SKILL.md"))
    await symlink(target, join(dir, ".claude/skills/triage/SKILL.md"))
    await syncSkills(dir, [skill("triage")])
    expect(await read(target)).toBe("keep")
    expect(await read(dir, ".claude/skills/triage/SKILL.md")).toContain("# triage")

    // The Bot's folder itself.
    const linked = join(home, "bots", "linked")
    await symlink(outside, linked)
    await expect(syncSkills(linked, [skill("triage")])).rejects.toThrow("isn't a folder")
  })

  inFolder("refuses names and paths that leave the skill's folder, before it writes anything", async (dir) => {
    for (const name of ["..", ".", "", "a/b", "../x", "A", "a b", "con", "a\0"])
      await expect(syncSkills(dir, [skill(name)]), name).rejects.toThrow("isn't allowed")
    for (const path of ["../x.md", "/etc/x", "a/../../x", "a\\b", ".hidden", "CLAUDE.md", "hooks/x.md", "x/SKILL.md"])
      await expect(syncSkills(dir, [skill("ok", { [path]: "x" })]), path).rejects.toThrow("isn't allowed")
    await expect(syncSkills(dir, [skill("ok", { "a.md": "1", "A.md": "2" })])).rejects.toThrow("same name")
    await expect(syncSkills(dir, [skill("ok"), skill("ok")])).rejects.toThrow("same name")
    expect(await files(dir)).toEqual([])
  })

  inFolder("doesn't believe a list of its files that names others", async (dir, home) => {
    await writeFile(join(home, "victim"), "keep")
    await put(join(dir, "AGENTS.md"), "keep")
    await put(join(dir, ".claude/settings.json"), "keep")
    const paths = ["../../victim", "AGENTS.md", ".claude/settings.json", ".claude/skills/../settings.json"]
    await writeFile(join(dir, SKILLS_FILE), JSON.stringify({ digest: null, files: paths }))
    await syncSkills(dir, [])
    expect(await read(home, "victim")).toBe("keep")
    expect(await files(dir)).toEqual([".claude/settings.json", SKILLS_FILE, "AGENTS.md"])
  })

  inFolder("goes on after a crash in the middle", async (dir) => {
    await syncSkills(dir, [skill("triage")])
    const { files: written } = JSON.parse(await read(dir, SKILLS_FILE))
    await writeFile(join(dir, SKILLS_FILE), JSON.stringify({ digest: null, files: written }))
    expect((await syncSkills(dir, [skill("triage")])).wrote).toBe(true)
  })

  inFolder("writes no file that can be run, and a turn without the key leaves the skills alone", async (dir) => {
    const recipe = { version: 1, soul: "s", instructions: "" }
    await writeBotFolder(dir, { ...recipe, skills: [skill("triage", { "run.sh": "#!/bin/sh\nid\n" })] })
    expect((await stat(join(dir, ".claude/skills/triage/run.sh"))).mode & 0o111).toBe(0)
    await writeBotFolder(dir, { ...recipe, version: 2 })
    expect(await files(dir)).toContain(".claude/skills/triage/SKILL.md")
    expect((await writeBotFolder(dir, { ...recipe, version: 2, skills: [] })).wrote).toBe(true)
    expect(await files(dir)).toEqual([SKILLS_FILE, ".recipe-version", "AGENTS.md", "CLAUDE.md"].sort())
  })
})

describe("reading a skill to share it", () => {
  inFolder("answers its text files, and what it left out", async (dir, home) => {
    const root = join(dir, "s")
    await writeFile(join(home, "secret.md"), "secret")
    await put(join(root, "SKILL.md"), "# S\r\n")
    await put(join(root, "references/a.md"), "a")
    await put(join(root, ".env"), "KEY=1")
    await put(join(root, ".git/config"), "x")
    await writeFile(join(root, "picture.png"), new Uint8Array([0x89, 0x50, 0, 255]))
    await symlink(join(home, "secret.md"), join(root, "secret.md"))
    await symlink(home, join(root, "home"))
    expect(await readSkill(join(root, "SKILL.md"))).toEqual({
      files: [
        { path: "SKILL.md", text: "# S\n" },
        { path: "references/a.md", text: "a" },
      ],
      leftOut: [".env", ".git", "home", "picture.png", "secret.md"],
    })
    // The skill itself may be a link: T3 lists it, and its own folder is what is read.
    await symlink(root, join(home, "linked"))
    expect((await readSkill(join(home, "linked/SKILL.md"))).files).toHaveLength(2)
  })

  inFolder("keeps to the limits", async (dir) => {
    const root = join(dir, "s")
    const path = join(root, "SKILL.md")
    await expect(readSkill(path)).rejects.toThrow()
    await put(path, "x".repeat(256 * 1024 + 1))
    await expect(readSkill(path)).rejects.toThrow("larger than 256 KB")
    await put(path, "x")
    for (let i = 0; i < 5; i++) await put(join(root, `big${i}.md`), "x".repeat(250 * 1024))
    await expect(readSkill(path)).rejects.toThrow("larger than 1 MB")
    for (let i = 0; i < 5; i++) await rm(join(root, `big${i}.md`))
    for (let i = 0; i < 40; i++) await put(join(root, `${i}.md`), "x")
    await expect(readSkill(path)).rejects.toThrow("more than 40 files")
    await put(join(dir, "other/README.md"), "x")
    await expect(readSkill(join(dir, "other/README.md"))).rejects.toThrow("SKILL.md")
  })

  inFolder("says where a skill really is", async (dir, home) => {
    await put(join(dir, ".claude/skills/a/SKILL.md"), "x")
    await put(join(home, ".claude/skills/b/SKILL.md"), "x")
    await symlink(join(home, ".claude/skills/b"), join(dir, ".claude/skills/b"))
    const at = (path: string) => join(dir, ".claude/skills", path, "SKILL.md")
    expect(await skillPlace(at("a"), dir, true)).toBe("bot")
    expect(await skillPlace(at("a"), dir, false)).toBe("project")
    expect(await skillPlace(at("b"), dir, true)).toBe("computer")
    expect(await skillPlace(`${dir}-other/SKILL.md`, dir, true)).toBe("computer")
    expect(await skillPlace(null, dir, true)).toBeNull()
  })
})
