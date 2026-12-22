import type { BotTemplatePackage } from "@nawah/contracts"
import { digestPackage } from "./digest.ts"

/** The parts an owner can take from an update one by one. Skills are compared file by file. */
export const TEMPLATE_FIELDS = [
  "name",
  "description",
  "category",
  "license",
  "licenseText",
  "author",
  "photo",
  "soul",
  "instructions",
  "chatMode",
  "automations",
  "connect",
  "firstTask",
] as const satisfies ReadonlyArray<keyof BotTemplatePackage>
export type TemplateField = (typeof TEMPLATE_FIELDS)[number]

export type FieldChange = {
  [F in TemplateField]: {
    readonly field: F
    readonly from: BotTemplatePackage[F]
    readonly to: BotTemplatePackage[F]
  }
}[TemplateField]

export interface FileChange {
  readonly skill: string
  /** Inside the skill's folder. */
  readonly path: string
  /** null: the file is new. */
  readonly from: string | null
  /** null: the file is gone. */
  readonly to: string | null
}

export interface TemplateDifference {
  readonly fields: ReadonlyArray<FieldChange>
  readonly files: ReadonlyArray<FileChange>
}

const skillFiles = (pkg: BotTemplatePackage) =>
  new Map(
    pkg.skills.flatMap((skill) =>
      skill.files.map((file) => [`${skill.name}/${file.path}`, { skill: skill.name, ...file }] as const),
    ),
  )

/** What changed between two versions. Both lists are empty exactly when the two have the same digest. */
export const comparePackages = (from: BotTemplatePackage, to: BotTemplatePackage): TemplateDifference => {
  // `digestPackage` compares by content, whatever order an object's keys are in.
  const fields = TEMPLATE_FIELDS.filter((field) => digestPackage(from[field]) !== digestPackage(to[field])).map(
    (field) => ({ field, from: from[field], to: to[field] }) as FieldChange,
  )
  const before = skillFiles(from)
  const after = skillFiles(to)
  const files = [...new Set([...before.keys(), ...after.keys()])].sort().flatMap((key): ReadonlyArray<FileChange> => {
    const [old, now] = [before.get(key), after.get(key)]
    if (old?.text === now?.text) return []
    const { skill, path } = (now ?? old)!
    return [{ skill, path, from: old?.text ?? null, to: now?.text ?? null }]
  })
  return { fields, files }
}
