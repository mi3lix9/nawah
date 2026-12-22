import { sha256 } from "@noble/hashes/sha2.js"
import { Hex } from "effect/encoding"
import { encodeText } from "./text.ts"

const byKey =
  (key: "name" | "path") =>
  (a: unknown, b: unknown): number => {
    const [x, y] = [a, b].map((v) => String((v as Record<string, unknown> | null)?.[key]))
    return x! < y! ? -1 : x! > y! ? 1 : 0
  }

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "null"
  const record = value as Record<string, unknown>
  const members = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
  return `{${members.join(",")}}`
}

/** Skills by name and their files by path: their order means nothing. The order of automations and services is kept. */
const sorted = (value: unknown): unknown => {
  const skills = (value as { skills?: unknown } | null)?.skills
  if (!Array.isArray(skills)) return value
  return {
    ...(value as object),
    skills: skills
      .map((skill: { files?: unknown } | null) =>
        Array.isArray(skill?.files) ? { ...skill, files: [...skill.files].sort(byKey("path")) } : skill,
      )
      .sort(byKey("name")),
  }
}

/**
 * A package's digest: SHA-256, in hex, of its canonical JSON (keys sorted, no spaces, skills sorted by name and their
 * files by path) in UTF-8.
 *
 * It covers every key of the package: name, description, category, licence and its text, author, photo, soul,
 * instructions, chat mode, every skill file, automations, services to connect and the first task. It doesn't cover the
 * names the author gave the files (`SOUL.md`, the photo), files the manifest doesn't name, keys of nawah-bot.json the
 * format doesn't know, Windows line breaks, or where the template came from.
 *
 * It takes parsed JSON as it is, unknown keys included. So check a downloaded package before decoding it, or a key a
 * newer publisher added changes the answer: `verifyPackage` does.
 */
export const digestPackage = (pkg: unknown): string => Hex.encode(sha256(encodeText(canonical(sorted(pkg)))))
