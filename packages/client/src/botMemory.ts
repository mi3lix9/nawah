// A Bot's memory is one Markdown string (`agents.notes`). Bot settings shows it as separate items; this reads the
// items out of the text and changes one of them in place. Nothing is ever re-printed: an edit replaces only that
// item's words, so headings, blank lines, nested lists, code and line endings stay byte for byte.

export interface MemoryItem {
  readonly _tag: "item"
  /** The item's whole line, without its line ending: how it is found again in a newer text. */
  readonly line: string
  /** Which one it is among identical lines (0 first). */
  readonly nth: number
  /** Its words, without the list mark. */
  readonly text: string
  /** Where the line starts, where its words start, and where they end. */
  readonly start: number
  readonly from: number
  readonly to: number
  /** Past the line ending. */
  readonly end: number
}

export type MemoryBlock =
  | MemoryItem
  | { readonly _tag: "heading"; readonly text: string; readonly start: number }
  /** Anything else with content (code, tables, nested lists, quotes): shown as it is, changed only as text. */
  | { readonly _tag: "raw"; readonly text: string; readonly start: number }

interface Line {
  readonly text: string
  readonly start: number
  /** Past the line ending. */
  readonly end: number
}

const linesOf = (md: string): ReadonlyArray<Line> => {
  const out: Array<Line> = []
  for (let start = 0; start < md.length;) {
    const nl = md.indexOf("\n", start)
    const end = nl < 0 ? md.length : nl + 1
    out.push({ text: md.slice(start, end).replace(/\r?\n$/, ""), start, end })
    start = end
  }
  return out
}

const LIST = /^(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/
const HEADING = /^#{1,6}(?:[ \t]+|$)/
const FENCE = /^ {0,3}(`{3,}|~{3,})/
const RULE = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|=+[ \t]*|-+[ \t]*)$/
/** Quotes, tables, HTML, link definitions. */
const OTHER = /^(?:>|\||<|\[[^\]]+\]:)/
const TABLE_RULE = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/

const isBlank = (s: string) => s.trim() === ""

/** Each line's kind, and whether the text ends inside code, a comment or HTML nobody closed. */
const scan = (lines: ReadonlyArray<Line>) => {
  const kinds: Array<"item" | "heading" | "raw" | "blank"> = []
  let fence: string | null = null
  let comment = false
  let html = false
  for (const [i, { text }] of lines.entries()) {
    if (fence !== null) {
      kinds.push("raw")
      const close = FENCE.exec(text)?.[1]
      if (close && close[0] === fence[0] && close.length >= fence.length && text.trim() === close) fence = null
      continue
    }
    if (comment) {
      kinds.push("raw")
      if (text.includes("-->")) comment = false
      continue
    }
    if (isBlank(text)) {
      kinds.push("blank")
      html = false
      continue
    }
    const next = lines[i + 1]?.text ?? ""
    const opened = FENCE.exec(text)?.[1]
    if (opened) {
      fence = opened
      kinds.push("raw")
    } else if (html) {
      kinds.push("raw")
    } else if (text.startsWith("<")) {
      if (text.startsWith("<!--")) comment = !text.includes("-->")
      else html = true
      kinds.push("raw")
    } else if (HEADING.test(text)) kinds.push("heading")
    // An underlined heading (`Title` over `===`), a rule, a table (its head row sits over dashes), an indented line.
    else if (RULE.test(text) || OTHER.test(text) || /^[ \t]/.test(text)) kinds.push("raw")
    else if (TABLE_RULE.test(text) || TABLE_RULE.test(next)) kinds.push("raw")
    else if (!LIST.test(text) && /^(?:=+|-+)[ \t]*$/.test(next)) kinds.push("raw")
    // A row under a table without a leading pipe.
    else if (text.includes("|") && kinds[i - 1] === "raw" && !LIST.test(text)) kinds.push("raw")
    // A list item that holds more under it (a nested list, a second paragraph) is not a simple line.
    else if (LIST.test(text) && holdsMore(lines, i)) kinds.push("raw")
    else kinds.push(text.replace(LIST, "").trim() === "" ? "raw" : "item")
  }
  return { kinds, open: fence !== null || comment }
}

const holdsMore = (lines: ReadonlyArray<Line>, i: number) => {
  for (let k = i + 1; k < lines.length; k++) if (!isBlank(lines[k]!.text)) return /^[ \t]/.test(lines[k]!.text)
  return false
}

/** The text's items, headings and everything else, in order (blank lines left out). */
export const parseMemory = (md: string): ReadonlyArray<MemoryBlock> => {
  const lines = linesOf(md)
  const { kinds } = scan(lines)
  const seen = new Map<string, number>()
  const out: Array<MemoryBlock> = []
  for (const [i, l] of lines.entries()) {
    const kind = kinds[i]!
    if (kind === "item") {
      const nth = seen.get(l.text) ?? 0
      seen.set(l.text, nth + 1)
      const from = l.start + (LIST.exec(l.text)?.[0].length ?? 0)
      const to = l.start + l.text.trimEnd().length
      out.push({
        _tag: "item",
        line: l.text,
        nth,
        text: md.slice(from, to),
        start: l.start,
        from,
        to,
        end: l.end,
      })
    } else if (kind === "heading")
      out.push({
        _tag: "heading",
        text: l.text
          .replace(HEADING, "")
          .replace(/[ \t]+#+[ \t]*$/, "")
          .trim(),
        start: l.start,
      })
    else if (kind === "raw") {
      const last = out.at(-1)
      // Raw lines in a row (blank ones between them too) read as one block.
      if (last?._tag === "raw" && kinds.slice(lineAt(lines, last.start), i).every((k) => k === "raw" || k === "blank"))
        out[out.length - 1] = { ...last, text: md.slice(last.start, l.start) + l.text }
      else out.push({ _tag: "raw", text: l.text, start: l.start })
    }
  }
  return out
}

const lineAt = (lines: ReadonlyArray<Line>, start: number) => lines.findIndex((l) => l.start === start)

export const memoryItems = (md: string): ReadonlyArray<MemoryItem> =>
  parseMemory(md).filter((b): b is MemoryItem => b._tag === "item")

/** One change to the memory. It names its item by its line, so it can be applied to a newer text too. */
export type MemoryChange =
  | { readonly _tag: "add"; readonly text: string }
  | { readonly _tag: "edit"; readonly line: string; readonly nth: number; readonly text: string }
  | { readonly _tag: "delete"; readonly line: string; readonly nth: number }

/** An item is one line: line breaks typed into it become spaces, and a bullet typed before it goes (it has its own). */
const words = (s: string) => {
  const line = s.replace(/\s*[\r\n]+\s*/g, " ").trim()
  return line.replace(/^[-*][ \t]+(?=[^-*\s])/, "")
}

const find = (md: string, change: { readonly line: string; readonly nth: number }) => {
  const same = memoryItems(md).filter((i) => i.line === change.line)
  // Identical lines are the same item to a reader: with fewer of them left, the last one does.
  return same[Math.min(change.nth, same.length - 1)]
}

const add = (md: string, text: string) => {
  const lines = linesOf(md)
  const eol = /\r\n/.test(md) ? "\r\n" : "\n"
  const { kinds, open } = scan(lines)
  // The text ends inside open code: a line after it would become code, so the item goes on top.
  if (open) return `- ${text}${eol}${eol}${md}`
  const last = kinds.findLastIndex((k) => k !== "blank")
  if (last < 0) return `${md}- ${text}${eol}`
  const l = lines[last]!
  const mark = kinds[last] === "item" ? LIST.exec(l.text)?.[0] : undefined
  const number = mark ? /^(\d+)([.)][ \t]+)/.exec(mark) : null
  const nextMark = number ? `${Number(number[1]) + 1}${number[2]}` : (/^[-*+][ \t]+/.exec(mark ?? "")?.[0] ?? "- ")
  const head = md.slice(0, l.end)
  const gap = head.endsWith("\n") ? "" : eol
  // Under a list or a plain line it follows on; under anything else a blank line keeps it out of that block.
  const blank = kinds[last] === "item" ? "" : eol
  return `${head}${gap}${blank}${nextMark}${text}${eol}${md.slice(l.end)}`
}

/**
 * The text with one change made, or null when it can't be: the item isn't there any more (the Bot rewrote or removed
 * it), or there is nothing to write.
 */
export const applyMemoryChange = (md: string, change: MemoryChange): string | null => {
  if (change._tag === "add") {
    const text = words(change.text)
    return text === "" ? null : add(md, text)
  }
  const item = find(md, change)
  if (!item) return null
  if (change._tag === "delete") return md.slice(0, item.start) + md.slice(item.end)
  const text = words(change.text)
  if (text === "") return null
  const next = md.slice(0, item.from) + text + md.slice(item.to)
  // With a list mark it stays one line whatever its words are.
  if (item.from > item.start) return next
  // A plain line that now reads as something else ("# …", "```") becomes a list item, so it can't swallow the rest.
  const reads = memoryItems(next).some((i) => i.start === item.start && i.text === text)
  return reads ? next : `${md.slice(0, item.from)}- ${text}${md.slice(item.to)}`
}
