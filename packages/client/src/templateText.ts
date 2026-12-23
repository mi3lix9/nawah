// A template's text for the preview, sharing and updates: lines with what hides in them made visible, where a finding
// is, the difference between two texts, and the folder as one zip file.
import type { BotTemplatePackage, TemplateDraft, TemplateEdits, TemplateFinding } from "@nawah/contracts"
import { comparePackages, type ShownPart, shownLine, type TemplateFile } from "@nawah/templates"

export { type ShownPart, shownLine }

/** The direction most of a text's letters have: a file keeps its indentation and its line numbers on that side. */
export const textDirection = (text: string): "ltr" | "rtl" => {
  const start = text.slice(0, 5000)
  const count = (letters: RegExp) => start.match(letters)?.length ?? 0
  return count(/[\u0590-\u08ff\ufb1d-\ufefc]/g) > count(/[A-Za-z\u00c0-\u024f]/g) ? "rtl" : "ltr"
}

/** Letters in one piece of a line. */
const PIECE = 100

/** A line in pieces of about one cost to draw: something hidden, or up to a hundred letters. */
export const linePieces = (line: string): ReadonlyArray<ShownPart> =>
  shownLine(line).flatMap((part) => {
    if (typeof part !== "string" || part.length <= PIECE) return [part]
    const pieces: Array<string> = []
    for (let at = 0; at < part.length;) {
      let end = at + PIECE
      // Not between the two halves of one character.
      if (/[\ud800-\udbff]/.test(part[end - 1] ?? "")) end++
      pieces.push(part.slice(at, end))
      at = end
    }
    return pieces
  })

/** Pieces drawn at once: of one line, and of all the lines on screen. More freezes a phone. */
const LINE_PIECES = 100
const PAGE_PIECES = 1000

/** How many pieces of each of these lines to draw at first: all of them in an ordinary text, fewer where lines are huge. */
export const firstPieces = (lines: ReadonlyArray<string>): number => {
  const counts = lines.map((line) => linePieces(line).length)
  let room = LINE_PIECES
  while (room > 1 && counts.reduce((sum, n) => sum + Math.min(n, room), 0) > PAGE_PIECES) room = Math.floor(room / 2)
  return room
}

/** A page of the preview, and the file and line in it to go to. */
export interface TemplatePlace {
  readonly part: "recipe" | "skill" | "automations" | "license"
  /** For "recipe": which of the two texts. For "skill": `<skill>/<path>`, or the skill's name alone. */
  readonly file: string | null
  readonly line: number | null
}

/** Where a finding is in the preview; null when it is about the template as a whole. */
export const findingPlace = ({ file, line, field }: TemplateFinding): TemplatePlace | null => {
  if (file === "SOUL.md") return { part: "recipe", file: "soul", line }
  if (file === "INSTRUCTIONS.md") return { part: "recipe", file: "instructions", line }
  if (file === "LICENSE") return { part: "license", file: null, line }
  if (file?.startsWith("skills/")) return { part: "skill", file: file.slice("skills/".length), line }
  return field?.startsWith("automations") ? { part: "automations", file: null, line: null } : null
}

export interface DiffLine {
  readonly kind: "same" | "added" | "removed"
  readonly text: string
}

/** Above this many cells the middle of two texts is shown as replaced whole, not compared line by line. */
const MAX_CELLS = 1_000_000

/** What changed between two texts, line by line. */
export const lineDiff = (from: string, to: string): ReadonlyArray<DiffLine> => {
  const a = from === "" ? [] : from.split("\n")
  const b = to === "" ? [] : to.split("\n")
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const as = (kind: DiffLine["kind"], lines: ReadonlyArray<string>) => lines.map((text) => ({ kind, text }))
  const x = a.slice(start, a.length - end)
  const y = b.slice(start, b.length - end)
  const middle: Array<DiffLine> = []
  if (x.length * y.length > MAX_CELLS) middle.push(...as("removed", x), ...as("added", y))
  else {
    // The longest common subsequence, from the end.
    const width = y.length + 1
    const best = new Uint32Array((x.length + 1) * width)
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        best[i * width + j] =
          x[i] === y[j]
            ? best[(i + 1) * width + j + 1]! + 1
            : Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!)
    let i = 0
    let j = 0
    while (i < x.length || j < y.length)
      if (i < x.length && j < y.length && x[i] === y[j]) {
        middle.push({ kind: "same", text: x[i++]! })
        j++
      } else if (j >= y.length || (i < x.length && best[(i + 1) * width + j]! >= best[i * width + j + 1]!))
        middle.push({ kind: "removed", text: x[i++]! })
      else middle.push({ kind: "added", text: y[j++]! })
  }
  return [...as("same", a.slice(0, start)), ...middle, ...as("same", a.slice(a.length - end))]
}

/** Only the changed lines with `context` lines around them; null stands for the lines left out. */
export const changedLines = (diff: ReadonlyArray<DiffLine>, context = 2): ReadonlyArray<DiffLine | null> => {
  const near = new Uint8Array(diff.length)
  diff.forEach((line, i) => {
    if (line.kind !== "same") near.fill(1, Math.max(0, i - context), i + context + 1)
  })
  const out: Array<DiffLine | null> = []
  diff.forEach((line, i) => {
    if (near[i] === 1) out.push(line)
    else if (out.at(-1) !== null) out.push(null)
  })
  return out
}

/**
 * Sharing again starts from what is shared now, not from the Bot's defaults: my description, category, licence and
 * first task, and the skills and automations that are in it and still can be.
 */
export const editsFromShared = (
  shared: BotTemplatePackage,
  draft: Pick<TemplateDraft, "skills" | "automations">,
): TemplateEdits => ({
  description: shared.description,
  category: shared.category,
  license: shared.license,
  licenseText: shared.licenseText,
  author: shared.author,
  photo: shared.photo !== null,
  connect: shared.connect,
  firstTask: shared.firstTask,
  skills: draft.skills
    .filter((s) => s.problem === null && shared.skills.some((o) => o.name === s.name))
    .map((s) => s.name),
  automations: draft.automations
    .filter((a) => a.problem === null && shared.automations.some((o) => o.name === a.name))
    .map((a) => a.id),
})

/** The parts that are different from what is shared now, each once; a skill by its name. */
export const changedSinceShared = (
  shared: BotTemplatePackage,
  now: BotTemplatePackage,
): { readonly fields: ReadonlyArray<string>; readonly skills: ReadonlyArray<string> } => {
  const { fields, files } = comparePackages(shared, now)
  return {
    fields: [...new Set(fields.map((f) => (f.field === "licenseText" ? "license" : f.field)))],
    skills: [...new Set(files.map((f) => f.skill))],
  }
}

// ---- the folder as one file ------------------------------------------------------------------------------

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (bytes: Uint8Array) => {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC[(c ^ byte) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** The files in a folder called `folder`, as an uncompressed zip: a template is 1 MB at most. */
export const zipFolder = (folder: string, files: ReadonlyArray<TemplateFile>): Uint8Array<ArrayBuffer> => {
  const encoder = new TextEncoder()
  const local: Array<Uint8Array> = []
  const central: Array<Uint8Array> = []
  let offset = 0
  let count = 0
  for (const file of files) {
    if ("link" in file) continue
    const name = encoder.encode(`${folder}/${file.path}`)
    const data = "text" in file ? encoder.encode(file.text) : file.bytes
    // What both headers have: version 2.0, names in UTF-8, stored, 1 January 1980, the checksum and the sizes.
    const common = new Uint8Array(26)
    const view = new DataView(common.buffer)
    view.setUint16(0, 20, true)
    view.setUint16(2, 0x0800, true)
    view.setUint16(8, 0x21, true)
    view.setUint32(10, crc32(data), true)
    view.setUint32(14, data.length, true)
    view.setUint32(18, data.length, true)
    view.setUint16(22, name.length, true)
    local.push(Uint8Array.of(0x50, 0x4b, 3, 4), common, name, data)
    const rest = new Uint8Array(14)
    new DataView(rest.buffer).setUint32(10, offset, true)
    central.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), common, rest, name)
    offset += 30 + name.length + data.length
    count++
  }
  const size = central.reduce((n, part) => n + part.length, 0)
  const end = new Uint8Array(22)
  const view = new DataView(end.buffer)
  view.setUint32(0, 0x06054b50, true)
  view.setUint16(8, count, true)
  view.setUint16(10, count, true)
  view.setUint32(12, size, true)
  view.setUint32(16, offset, true)
  const out = new Uint8Array(offset + size + end.length)
  let at = 0
  for (const part of [...local, ...central, end]) {
    out.set(part, at)
    at += part.length
  }
  return out
}
