// Writes the templates the gallery starts with: Nawah's own, and those of cobusgreyling/grok-bot-templates (MIT).
// The result is committed, so publishing never needs that repository. Run it only to change the result:
//
//   bun seed/convert.ts <checkout of cobusgreyling/grok-bot-templates at the commit below>
//
// The checkout is only read as text. Without it, only Nawah's own templates are written.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { BOT_TEMPLATES } from "@nawah/contracts"
import { type TemplateFile, hasErrors, readPackage, writePackage } from "@nawah/templates"
import { convertGrokTemplate } from "@nawah/templates/grok"
import { Glob } from "bun"

const here = import.meta.dir
const GROK_COMMIT = "4f3f28b4e6578cd227ff7f4b78ec91d15fd091b5"

/** About the Grok catalogue itself: they install, score or write its own files, so nothing is left without it. */
const LEFT_OUT = ["foundry", "installer"]
/** Names the catalogue in a sentence that says nothing without it. */
const OMIT = ["catalog"]

/** What a Grok Bot calls its description, a Nawah Bot calls its instructions. */
const INSTRUCTIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bdescription still contains\b/g, "instructions still contain"],
  [/\ba redacted description\b/g, "redacted instructions"],
  [/\ba description diff\b/g, "a diff of its instructions"],
  [/\bdescription diff\b/g, "diff of the instructions"],
  [/\bdescription-ready\b/g, "ready-to-paste"],
  [/\bdescription\b/g, "instructions"],
]
/** Rewordings by hand, in a template and its skills. */
const EDITS: Record<string, ReadonlyArray<readonly [RegExp, string]>> = {
  gardener: INSTRUCTIONS,
  sanitizer: [
    ...INSTRUCTIONS,
    [/\s+and\s+a\s+reminder\s+that\s+recipients\s+accept\s+third-party\s+bot\s+terms/g, ""],
    [/\bjob, autonomy, never-list\b/g, "job, never-list"],
  ],
  // A skill that installs teams from the Grok catalogue.
  roster: [[/^skills:\n {2}- install-team$/m, "skills: []"]],
}

const save = async (folder: string, files: ReadonlyArray<TemplateFile>) => {
  for (const file of files) {
    if (!("text" in file)) throw new Error(`${folder}: ${file.path} isn't text`)
    const path = join(folder, file.path)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, file.text)
  }
}

const nawah = {
  assistant: { category: "assistant", description: "Answers questions and helps with everyday tasks" },
  coder: { category: "engineering", description: "Makes small, tested changes in your project" },
  reviewer: { category: "engineering", description: "Reviews a change and says what blocks it" },
  writer: { category: "writing", description: "Drafts, edits and summarizes text in your voice" },
}

const writeNawah = async () => {
  const license = await readFile(join(here, "../../../LICENSE"), "utf8")
  await rm(join(here, "nawah"), { recursive: true, force: true })
  for (const template of BOT_TEMPLATES) {
    if (template.id === "blank") continue
    const files = writePackage({
      schema: 1,
      name: template.name,
      ...nawah[template.id],
      license: "MIT",
      licenseText: license,
      author: { name: "Nawah", url: "https://github.com/mi3lix9/nawah" },
      photo: null,
      soul: `${template.soul}\n`,
      instructions: `${template.instructions}\n`,
      chatMode: template.chatMode,
      skills: [],
      automations: [],
      connect: [],
      firstTask: null,
    })
    await save(join(here, "nawah", template.id), files)
  }
}

const writeGrok = async (root: string) => {
  const texts = (pattern: string) =>
    Promise.all([...new Glob(pattern).scanSync(root)].sort().map((path) => readFile(join(root, path), "utf8")))
  const [skills, routines, license] = await Promise.all([
    texts("skills/*/skill.yaml"),
    texts("routines/*/routine.yaml"),
    readFile(join(root, "LICENSE"), "utf8"),
  ])
  const folders = [...new Glob("templates/*/*/template.yaml").scanSync(root)].sort().map(dirname)
  const idOf = (folder: string) => folder.slice(folder.lastIndexOf("/") + 1)
  const kept = folders.filter((folder) => !LEFT_OUT.includes(idOf(folder)))
  const templates = await Promise.all(
    kept.map(async (folder) => ({ folder, yaml: await readFile(join(root, folder, "template.yaml"), "utf8") })),
  )
  const bots = Object.fromEntries(
    templates.map(({ folder, yaml }) => [idOf(folder), /^name: (.{1,60})$/m.exec(yaml)?.[1] ?? idOf(folder)]),
  )

  await rm(join(here, "grok-bot-templates"), { recursive: true, force: true })
  for (const { folder, yaml } of templates) {
    const edit = (text: string) =>
      (EDITS[idOf(folder)] ?? []).reduce((edited, [from, to]) => edited.replace(from, to), text)
    const converted = convertGrokTemplate({
      template: edit(yaml),
      skills: skills.map(edit),
      routines,
      bots,
      author: { name: "Cobus Greyling", url: "https://github.com/cobusgreyling" },
      license: { name: "MIT", text: license },
      omit: OMIT,
    })
    const read = readPackage(converted.files, { forGallery: true })
    if (hasErrors(read.findings)) throw new Error(`${folder}: ${JSON.stringify(read.findings, null, 2)}`)
    await save(join(here, "grok-bot-templates", idOf(folder)), converted.files)
    const notes = [...converted.dropped, ...read.findings.map((f) => `${f.level} ${f.rule} ${f.file}:${f.line}`)]
    console.log(`${folder}${notes.map((note) => `\n    ${note}`).join("")}`)
  }
  const catalogue = {
    repository: "cobusgreyling/grok-bot-templates",
    commit: GROK_COMMIT,
    updatedAt: "2026-09-24T13:37:03Z",
    paths: Object.fromEntries(kept.map((folder) => [idOf(folder), folder])),
  }
  await writeFile(join(here, "grok-bot-templates", "source.json"), `${JSON.stringify(catalogue, null, 2)}\n`)
  console.log(`${kept.length} of ${folders.length} converted; left out: ${LEFT_OUT.join(", ")}`)
}

await writeNawah()
const checkout = process.argv[2]
if (checkout !== undefined) await writeGrok(checkout)
