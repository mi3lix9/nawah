import type { BotTemplateManifest, BotTemplatePackage } from "@nawah/contracts"
import { TEMPLATE_MANIFEST_FILE } from "@nawah/contracts"
import { Result } from "effect"
import { Base64 } from "effect/encoding"
import type { TemplateFile } from "./files.ts"

const PHOTO_NAMES = { "image/png": "photo.png", "image/jpeg": "photo.jpg", "image/webp": "photo.webp" } as const

const manifestOf = (pkg: BotTemplatePackage): BotTemplateManifest => ({
  schema: 1,
  name: pkg.name,
  description: pkg.description,
  category: pkg.category,
  ...(pkg.license === null ? {} : { license: pkg.license }),
  ...(pkg.author === null ? {} : { author: pkg.author }),
  ...(pkg.photo === null ? {} : { photo: PHOTO_NAMES[pkg.photo.mediaType] }),
  ...(pkg.soul === "" ? {} : { soul: "SOUL.md" }),
  ...(pkg.instructions === "" ? {} : { instructions: "INSTRUCTIONS.md" }),
  ...(pkg.chatMode === null ? {} : { chatMode: pkg.chatMode }),
  ...(pkg.skills.length === 0 ? {} : { skills: pkg.skills.map((s) => `skills/${s.name}`) }),
  ...(pkg.automations.length === 0 ? {} : { automations: pkg.automations }),
  ...(pkg.connect.length === 0 ? {} : { connect: pkg.connect }),
  ...(pkg.firstTask === null ? {} : { firstTask: pkg.firstTask }),
})

/** The package's text files, the manifest first. */
export const writeTextFiles = (pkg: BotTemplatePackage): ReadonlyArray<{ path: string; text: string }> => [
  { path: TEMPLATE_MANIFEST_FILE, text: `${JSON.stringify(manifestOf(pkg), null, 2)}\n` },
  ...(pkg.soul === "" ? [] : [{ path: "SOUL.md", text: pkg.soul }]),
  ...(pkg.instructions === "" ? [] : [{ path: "INSTRUCTIONS.md", text: pkg.instructions }]),
  ...(pkg.licenseText === null ? [] : [{ path: "LICENSE", text: pkg.licenseText }]),
  ...pkg.skills.flatMap((skill) =>
    skill.files.map((file) => ({ path: `skills/${skill.name}/${file.path}`, text: file.text })),
  ),
]

/** The folder of a package, ready to save. Reading it again gives a package with the same digest. */
export const writePackage = (pkg: BotTemplatePackage): ReadonlyArray<TemplateFile> => {
  if (pkg.photo === null) return writeTextFiles(pkg)
  const bytes = Result.getOrThrow(Base64.decode(pkg.photo.data))
  return [...writeTextFiles(pkg), { path: PHOTO_NAMES[pkg.photo.mediaType], bytes }]
}
