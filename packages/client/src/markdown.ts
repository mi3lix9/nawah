/**
 * Markdown for messages: CommonMark + GFM, parsed to a plain tree that web and mobile render
 * with their own elements. Never HTML: raw HTML in a message is shown as text.
 *
 *   parseMarkdown(body)            → Block[]   what a sent message renders
 *   highlightMarkdown(text)        → MarkSpan[] styled ranges for the live composer (markers stay in the text)
 *   applyFormat(text, sel, format) → { text, sel } what a toolbar button / shortcut / selection menu does
 */
import { findLinks } from "@nawah/contracts"
import { marked, type Token, type Tokens } from "marked"

export type Inline =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "strong" | "em" | "del"; readonly children: ReadonlyArray<Inline> }
  | { readonly type: "code"; readonly text: string }
  /** Only http:, https: and mailto: hrefs; any other link is rendered as its text. */
  | { readonly type: "link"; readonly href: string; readonly children: ReadonlyArray<Inline> }
  /**
   * `@handle` outside code (same rule as `findMentionTokens`). The renderer resolves it with `message.mentions`.
   * A Group name passed to `parseMarkdown` (`@everyone`, `@room`, a role, spaces included) is one mention too: `handle`
   * is the name lowercased and `text` the name as written, which the renderer shows.
   */
  | { readonly type: "mention"; readonly handle: string; readonly text?: string }
  /** Telegram's `#tag` outside code (same rule as `findHashtags`); `tag` is as written, without the `#`. */
  | { readonly type: "hashtag"; readonly tag: string }
  /** The `index`th of the stickers passed to `parseMarkdown`; `text` is its fallback emoji. */
  | { readonly type: "sticker"; readonly index: number; readonly text: string }
  | { readonly type: "br" }

export type ListItem = { readonly checked: boolean | null; readonly children: ReadonlyArray<Block> }

export type Block =
  | { readonly type: "paragraph"; readonly children: ReadonlyArray<Inline> }
  | { readonly type: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly children: ReadonlyArray<Inline> }
  | { readonly type: "code"; readonly lang: string | null; readonly text: string }
  | { readonly type: "quote"; readonly children: ReadonlyArray<Block> }
  | {
      readonly type: "list"
      readonly ordered: boolean
      readonly start: number
      readonly items: ReadonlyArray<ListItem>
    }
  | {
      readonly type: "table"
      readonly align: ReadonlyArray<"left" | "center" | "right" | null>
      readonly header: ReadonlyArray<ReadonlyArray<Inline>>
      readonly rows: ReadonlyArray<ReadonlyArray<ReadonlyArray<Inline>>>
    }
  | { readonly type: "hr" }

/** A styled range of the composer's text, [from, to). Spans may nest (bold inside a quote). */
export type MarkSpan = {
  readonly from: number
  readonly to: number
  readonly kind:
    | "strong"
    | "em"
    | "del"
    | "code"
    | "codeblock"
    | "link"
    | "heading"
    | "quote"
    | "list"
    | "mention"
    | "hashtag"
    /** A `$skill` for a Bot (same rule as `findSkillTokens`); messages show it as text. */
    | "skill"
    /** A `:name:` that is a sticker I have; the composer adds these itself (`stickerTokens`). */
    | "sticker"
    /** The syntax itself (`**`, `_`, `` ` ``, `#`, `>`, `- `, `[`, `](url)`): shown dimmed. */
    | "marker"
}

export type Format = "bold" | "italic" | "strike" | "code" | "link" | "bullet" | "numbered" | "quote" | "codeblock"

export type Selection = { readonly start: number; readonly end: number }

// ---- parseMarkdown ----

const SAFE_HREF = /^(https?:|mailto:)/i
const MENTION = /@[a-z0-9_]{3,30}(?![a-z0-9_])/iy
/** `findHashtags`' rule at one position: the tag must hold a letter or "_". */
const HASHTAG = /#([\p{L}\p{M}\p{N}_]{1,64})(?![\p{L}\p{M}\p{N}_])/uy
const SKILL = /\$([a-zA-Z0-9][a-zA-Z0-9_-]*(?::[a-zA-Z0-9_-]+)*)(?![a-zA-Z0-9_:-])/y
const skillAt = (text: string, at: number): string | null => {
  SKILL.lastIndex = at
  const m = SKILL.exec(text)
  return m && /[a-zA-Z]/.test(m[1]!) && !/^[0-9][0-9_]*(?:[kK]|[mMbBtT]n?)?$/.test(m[1]!) ? m[1]! : null
}
const hashtagAt = (text: string, at: number): string | null => {
  HASHTAG.lastIndex = at
  const m = HASHTAG.exec(text)
  return m && /[\p{L}_]/u.test(m[1]!) ? m[1]! : null
}

/** The fallback emoji of the body's stickers, by index (set for one `parseMarkdown` call). */
let stickerTexts: ReadonlyArray<string> = []
/** A sticker's place in the source while it is parsed: its index between two characters no text has. */
const STICKER = /\uFDD0(\d+)\uFDD1/g
/** The source with its emoji back, where a sticker can't be drawn (code, a link's address). */
const plain = (text: string) =>
  stickerTexts.length === 0 ? text : text.replace(STICKER, (_, n: string) => stickerTexts[Number(n)] ?? "")

/** Appends an inline, merging adjacent text so escapes and raw HTML don't fragment it; stickers come out of the text. */
const add = (out: Inline[], i: Inline) => {
  if (i.type === "text" && stickerTexts.length > 0 && i.text.includes("\uFDD0")) {
    let from = 0
    for (const m of i.text.matchAll(STICKER)) {
      if (m.index > from) add(out, { type: "text", text: i.text.slice(from, m.index) })
      const index = Number(m[1])
      out.push({ type: "sticker", index, text: stickerTexts[index] ?? "" })
      from = m.index + m[0].length
    }
    if (from > 0) {
      if (from < i.text.length) add(out, { type: "text", text: i.text.slice(from) })
      return
    }
  }
  const last = out[out.length - 1]
  if (last?.type === "text" && i.type === "text") out[out.length - 1] = { type: "text", text: last.text + i.text }
  else out.push(i)
}

/** The Group names the body being parsed may mention, longest first (set for one `parseMarkdown` call). */
let groupNames: ReadonlyArray<string> = []

const namesToFind = (names: ReadonlyArray<string>) =>
  [...new Set(names.filter((n) => n !== "" && n !== "@everyone"))].sort((a, b) => b.length - a.length)

/** The Group name written at `at` (just after "@"), with the same end rule as `findGroupMentionTokens`. */
const groupNameAt = (text: string, at: number): string | null => {
  for (const name of groupNames) {
    const written = text.slice(at, at + name.length)
    if (written.toLowerCase() === name.toLowerCase() && !/[\p{L}\p{N}_]/u.test(text[at + name.length] ?? " "))
      return written
  }
  return null
}

const textWithMentions = (text: string, out: Inline[]) => {
  let from = 0
  for (let at = text.search(/[@#]/); at >= 0; at = nextMark(text, at + 1)) {
    if (at < from || (at > 0 && !/[\s(]/.test(text[at - 1]!))) continue
    if (text[at] === "#") {
      const tag = hashtagAt(text, at)
      if (!tag) continue
      if (at > from) add(out, { type: "text", text: text.slice(from, at) })
      out.push({ type: "hashtag", tag })
      from = at + 1 + tag.length
      continue
    }
    const group = groupNameAt(text, at + 1)
    if (group) {
      if (at > from) add(out, { type: "text", text: text.slice(from, at) })
      out.push({ type: "mention", handle: group.toLowerCase(), text: group })
      from = at + 1 + group.length
      continue
    }
    MENTION.lastIndex = at
    const m = MENTION.exec(text)
    if (!m) continue
    if (at > from) add(out, { type: "text", text: text.slice(from, at) })
    out.push({ type: "mention", handle: m[0].slice(1).toLowerCase() })
    from = at + m[0].length
  }
  if (from < text.length) add(out, { type: "text", text: text.slice(from) })
}

const nextMark = (text: string, from: number) => {
  const i = text.slice(from).search(/[@#]/)
  return i < 0 ? -1 : from + i
}

const inlines = (tokens: ReadonlyArray<Token>): ReadonlyArray<Inline> => {
  const out: Inline[] = []
  for (const tok of tokens) {
    switch (tok.type) {
      case "text":
        if ("tokens" in tok && tok.tokens) for (const i of inlines(tok.tokens)) add(out, i)
        else textWithMentions(tok.text, out)
        break
      case "escape":
        add(out, { type: "text", text: tok.text })
        break
      case "strong":
      case "em":
      case "del":
        out.push({ type: tok.type, children: inlines((tok as Tokens.Strong).tokens) })
        break
      case "codespan":
        out.push({ type: "code", text: plain((tok as Tokens.Codespan).text) })
        break
      case "br":
        out.push({ type: "br" })
        break
      case "link": {
        const link = tok as Tokens.Link
        const kids = inlines(link.tokens)
        if (SAFE_HREF.test(link.href)) out.push({ type: "link", href: plain(link.href), children: kids })
        else for (const i of kids) add(out, i)
        break
      }
      case "image":
        add(out, { type: "text", text: (tok as Tokens.Image).text })
        break
      case "checkbox":
        break
      default:
        add(out, { type: "text", text: tok.raw })
    }
  }
  return out
}

const rawText = (text: string): ReadonlyArray<Inline> => {
  const out: Inline[] = []
  add(out, { type: "text", text })
  return out
}

const blocks = (tokens: ReadonlyArray<Token>): ReadonlyArray<Block> => {
  const out: Block[] = []
  for (const tok of tokens) {
    switch (tok.type) {
      case "heading": {
        const h = tok as Tokens.Heading
        out.push({ type: "heading", level: h.depth as 1, children: inlines(h.tokens) })
        break
      }
      case "paragraph":
      case "text": {
        const p = tok as Tokens.Paragraph
        out.push({ type: "paragraph", children: inlines(p.tokens ?? [{ type: "text", raw: p.raw, text: p.text }]) })
        break
      }
      case "html":
        out.push({ type: "paragraph", children: rawText(tok.raw.trim()) })
        break
      case "code": {
        const c = tok as Tokens.Code
        out.push({ type: "code", lang: c.lang ? plain(c.lang) : null, text: plain(c.text) })
        break
      }
      case "blockquote":
        out.push({ type: "quote", children: blocks((tok as Tokens.Blockquote).tokens) })
        break
      case "list": {
        const l = tok as Tokens.List
        const typed = l.ordered && l.items.length === 1 ? /^\s*(\d+[.)])\s/.exec(l.items[0]!.raw)?.[1] : undefined
        if (typed && !l.items[0]!.task) {
          // One numbered line ("2026. What a year") is a sentence: it stays as it was typed.
          const [first, ...rest] = blocks(l.items[0]!.tokens)
          const number: Inline = { type: "text", text: `${typed} ` }
          const children: Inline[] = [number]
          if (first?.type === "paragraph") for (const i of first.children) add(children, i)
          out.push({ type: "paragraph", children }, ...(!first || first.type === "paragraph" ? rest : [first, ...rest]))
          break
        }
        out.push({
          type: "list",
          ordered: l.ordered,
          start: typeof l.start === "number" ? l.start : 1,
          items: l.items.map((it) => ({ checked: it.task ? !!it.checked : null, children: blocks(it.tokens) })),
        })
        break
      }
      case "table": {
        const tb = tok as Tokens.Table
        out.push({
          type: "table",
          align: tb.align,
          header: tb.header.map((c) => inlines(c.tokens)),
          rows: tb.rows.map((r) => r.map((c) => inlines(c.tokens))),
        })
        break
      }
      case "hr":
        out.push({ type: "hr" })
        break
    }
  }
  return out
}

/** The body with each sticker's span replaced by its mark; a span that doesn't fit is left as its emoji. */
const withStickerMarks = (body: string, stickers: ReadonlyArray<{ readonly start: number; readonly end: number }>) => {
  if (stickers.length === 0) return body
  const clean = (s: string) => s.replace(/[\uFDD0\uFDD1]/g, "")
  let out = ""
  let from = 0
  stickers.forEach((s, i) => {
    if (s.start < from || s.end <= s.start || s.end > body.length) return
    out += `${clean(body.slice(from, s.start))}\uFDD0${i}\uFDD1`
    from = s.end
  })
  return out + clean(body.slice(from))
}

/**
 * Parses a message body. Pure; never throws. `names` are the Group's mentionable names (`everyone`, `room`, role
 * names, spaces allowed): each `@name` becomes one mention, so a role like "Core team" highlights whole. `stickers` are
 * the message's spans over the body, in order: each comes out as a "sticker" inline.
 */
export const parseMarkdown = (
  body: string,
  names: ReadonlyArray<string> = [],
  stickers: ReadonlyArray<{ readonly start: number; readonly end: number }> = [],
): ReadonlyArray<Block> => {
  const src = withStickerMarks(body, stickers).replace(/\r\n?/g, "\n")
  stickerTexts = stickers.map((s) => body.slice(s.start, s.end))
  groupNames = namesToFind(names)
  try {
    return blocks(marked.lexer(src, { gfm: true, breaks: true }))
  } catch {
    return src.trim() ? [{ type: "paragraph", children: rawText(src) }] : []
  } finally {
    groupNames = []
    stickerTexts = []
  }
}

/** `[name]: address` on a line of its own gives an address to `[name]` anywhere, above it too. */
const DEFINITION = /^[ \t>]*\[[^\]]+\]:/m

/**
 * `parseMarkdown` for words that come a few at a time: what it gives is the same, and a block that is the same as last
 * time is the same object, so nobody draws it again. Only the last two blocks are read anew: what comes in can end the last
 * one ("#", then "#tag") and give its line back to the one before; nothing above them changes.
 */
export const growingMarkdown = (): typeof parseMarkdown => {
  /** `done`: another block came after it. The last is never taken as it was: it may say the same and mean something else. */
  interface Read {
    readonly raw: string
    readonly text: string
    readonly done: boolean
    readonly blocks: ReadonlyArray<Block>
  }
  let was: ReadonlyArray<Read> = []
  let known = ""
  return (body, names = [], stickers = []) => {
    if (stickers.length > 0 || body.includes("\r") || DEFINITION.test(body)) {
      was = []
      return parseMarkdown(body, names, stickers)
    }
    if (known !== names.join("\n")) was = []
    known = names.join("\n")
    let kept = 0
    let at = 0
    // An empty line is a token too: two blocks from the end can be four tokens. And only an empty line parts two blocks
    // for good: whether "1." right under a paragraph begins a list depends on both.
    for (let i = 0, end = 0; i < was.length - 4 && body.startsWith(was[i]!.raw, end); i++) {
      end += was[i]!.raw.length
      if (body.startsWith("\n\n", end - 2)) [kept, at] = [i + 1, end]
    }
    try {
      const read = marked.lexer(body.slice(at), { gfm: true, breaks: true })
      const last = read.findLastIndex((tok) => tok.type !== "space")
      groupNames = namesToFind(names)
      was = [
        ...was.slice(0, kept),
        ...read.map((tok, i): Read => {
          const old = was[kept + i]
          const text = "text" in tok ? String(tok.text) : ""
          if (old?.done && old.raw === tok.raw && old.text === text) return old
          return { raw: tok.raw, text, done: i < last, blocks: blocks([tok]) }
        }),
      ]
      return was.flatMap((t) => t.blocks)
    } catch {
      was = []
      return parseMarkdown(body, names)
    } finally {
      groupNames = []
    }
  }
}

// ---- highlightMarkdown ----

const WS = /\s/
const isWord = (c: string | undefined) => c !== undefined && /[A-Za-z0-9]/.test(c)

/** Index of the closing delimiter `d` for an opener at `i`, or -1. The closer must follow a non-space. */
const findClose = (s: string, d: string, i: number, to: number): number => {
  const n = d.length
  const c = d[0]!
  for (let j = i + n; j + n <= to; j++) {
    if (s[j] === "\\") j++
    else if (s[j] === "`") {
      const k = s.indexOf("`", j + 1) // a closer inside a code span doesn't count
      if (k > 0 && k < to) j = k
    } else if (s.startsWith(d, j) && !WS.test(s[j - 1]!)) {
      if (n === 1 && (s[j + 1] === c || s[j - 1] === c)) {
        while (s[j + 1] === c) j++ // step over a doubled delimiter
        continue
      }
      if (c === "_" && isWord(s[j + n])) continue
      return j
    }
  }
  return -1
}

const LINK = /\[([^\]\n]+)\]\(([^)\s]*)\)/y

const scanInline = (s: string, from: number, to: number, out: MarkSpan[]) => {
  const wrap = (a: number, b: number, n: number, kind: MarkSpan["kind"]) => {
    out.push({ from: a, to: b, kind }, { from: a, to: a + n, kind: "marker" }, { from: b - n, to: b, kind: "marker" })
    scanInline(s, a + n, b - n, out)
  }
  // A delimiter with no closer anywhere after one opener has none after any later opener: skip the rescans.
  const noCloser = new Set<string>()
  for (let i = from; i < to; i++) {
    const ch = s[i]!
    if (ch === "\\") i++
    else if (ch === "`") {
      let n = 1
      while (s[i + n] === "`") n++
      const j = s.indexOf("`".repeat(n), i + n)
      if (j > i + n && j < to) {
        out.push(
          { from: i, to: j + n, kind: "code" },
          { from: i, to: i + n, kind: "marker" },
          { from: j, to: j + n, kind: "marker" },
        )
        i = j + n - 1
      } else i += n - 1
    } else if (ch === "[") {
      LINK.lastIndex = i
      const m = LINK.exec(s)
      if (m && i + m[0].length <= to) {
        const end = i + m[0].length
        const close = i + 1 + m[1]!.length
        out.push(
          { from: i, to: end, kind: "link" },
          { from: i, to: i + 1, kind: "marker" },
          { from: close, to: end, kind: "marker" },
        )
        scanInline(s, i + 1, close, out)
        i = end - 1
      }
    } else if (ch === "*" || ch === "_" || ch === "~") {
      if (ch === "_" && isWord(s[i - 1])) continue
      const delims = s[i + 1] === ch ? [ch + ch, ch] : [ch]
      for (const d of delims) {
        const after = s[i + d.length]
        if ((ch === "~" && d.length === 1) || noCloser.has(d) || i + d.length >= to || WS.test(after!)) continue
        const j = findClose(s, d, i, to)
        if (j < 0) {
          noCloser.add(d)
          continue
        }
        wrap(i, j + d.length, d.length, ch === "~" ? "del" : d.length === 2 ? "strong" : "em")
        i = j + d.length - 1
        break
      }
    } else if (ch === "h" && s.startsWith("https://", i) && (i === 0 || /[\s(]/.test(s[i - 1]!))) {
      // A bare link, as `parseMarkdown` will link it (trailing punctuation left out, like `findLinks`).
      const url = findLinks(s.slice(i, to))[0]
      if (url && s.startsWith(url, i)) {
        out.push({ from: i, to: i + url.length, kind: "link" })
        i += url.length - 1
      }
    } else if (ch === "@" && (i === 0 || /[\s(]/.test(s[i - 1]!))) {
      MENTION.lastIndex = i
      const m = MENTION.exec(s)
      if (m && i + m[0].length <= to) {
        out.push({ from: i, to: i + m[0].length, kind: "mention" })
        i += m[0].length - 1
      }
    } else if (ch === "$" && (i === 0 || /[\s(]/.test(s[i - 1]!))) {
      const name = skillAt(s, i)
      if (name && i + 1 + name.length <= to) {
        out.push({ from: i, to: i + 1 + name.length, kind: "skill" })
        i += name.length
      }
    } else if (ch === "#" && (i === 0 || /[\s(]/.test(s[i - 1]!))) {
      const tag = hashtagAt(s, i)
      if (tag && i + 1 + tag.length <= to) {
        out.push({ from: i, to: i + 1 + tag.length, kind: "hashtag" })
        i += tag.length
      }
    }
  }
}

const FENCE = /^ {0,3}(```|~~~)/
const HEADING = /^ {0,3}#{1,6}[ \t]+/
const QUOTE = /^ {0,3}> ?/
const LIST = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/

/** Styled ranges for the live composer, sorted by `from`. Pure; never throws; cheap enough to run per keystroke. */
export const highlightMarkdown = (text: string): ReadonlyArray<MarkSpan> => {
  const out: MarkSpan[] = []
  let fence: { from: number; mark: string } | null = null
  for (let pos = 0; pos <= text.length;) {
    const nl = text.indexOf("\n", pos)
    const next = nl < 0 ? text.length + 1 : nl + 1
    let end = nl < 0 ? text.length : nl
    if (text[end - 1] === "\r") end-- // CRLF: the CR is not content
    const line = text.slice(pos, end)
    if (fence) {
      if (line.startsWith(fence.mark) && !line.slice(fence.mark.length).trim()) {
        out.push({ from: fence.from, to: end, kind: "codeblock" }, { from: pos, to: end, kind: "marker" })
        fence = null
      }
    } else {
      const f = FENCE.exec(line)
      if (f) {
        fence = { from: pos, mark: f[1]! }
        out.push({ from: pos, to: end, kind: "marker" })
      } else if (line) {
        const h = HEADING.exec(line)
        const q = !h && QUOTE.exec(line)
        const l = !h && !q && LIST.exec(line)
        const m = h || q || l
        if (m)
          out.push(
            { from: pos, to: end, kind: h ? "heading" : q ? "quote" : "list" },
            { from: pos, to: pos + m[0].length, kind: "marker" },
          )
        scanInline(text, pos + (m ? m[0].length : 0), end, out)
      }
    }
    pos = next
  }
  if (fence) out.push({ from: fence.from, to: text.length, kind: "codeblock" })
  return out.filter((s) => s.from < s.to).sort((a, b) => a.from - b.from || b.to - a.to)
}

// ---- applyFormat ----

const WRAP: Partial<Record<Format, string>> = { bold: "**", italic: "_", strike: "~~", code: "`" }
const PREFIX: Partial<Record<Format, { has: RegExp; add: (n: number) => string }>> = {
  bullet: { has: /^- /, add: () => "- " },
  numbered: { has: /^\d+\. /, add: (n) => `${n}. ` },
  quote: { has: /^> /, add: () => "> " },
}

/**
 * Applies a format to the selection: inline formats wrap it (or unwrap when already wrapped; with an empty
 * selection they insert the markers and put the caret between them), block formats prefix each selected line.
 * `link` wraps as `[text](url)` and selects `url`.
 */
export const applyFormat = (
  text: string,
  sel: Selection,
  format: Format,
): { readonly text: string; readonly sel: Selection } => {
  const start = Math.min(sel.start, sel.end, text.length)
  const end = Math.min(text.length, Math.max(sel.start, sel.end))
  const before = text.slice(0, start)
  const mid = text.slice(start, end)
  const after = text.slice(end)
  const done = (t: string, s: number, e = s) => ({ text: t, sel: { start: s, end: e } })

  const d = WRAP[format]
  if (d) {
    const n = d.length
    // A one-char delimiter that is part of a longer run (`__x__` for italic) belongs to another format.
    const lone = (c: string | undefined) => n > 1 || c !== d
    if (before.endsWith(d) && after.startsWith(d) && lone(before[before.length - n - 1]) && lone(after[n]))
      return done(before.slice(0, -n) + mid + after.slice(n), start - n, end - n)
    if (mid.length >= 2 * n && mid.startsWith(d) && mid.endsWith(d) && lone(mid[n]) && lone(mid[mid.length - n - 1]))
      return done(before + mid.slice(n, -n) + after, start, end - 2 * n)
    return done(before + d + mid + d + after, start + n, end + n)
  }

  if (format === "link") {
    const label = mid || "text"
    const s = start + label.length + 3
    return done(`${before}[${label}](url)${after}`, s, s + 3)
  }

  if (format === "codeblock") {
    if (before.endsWith("```\n") && after.startsWith("\n```"))
      return done(before.slice(0, -4) + mid + after.slice(4), start - 4, end - 4)
    const lead = before && !before.endsWith("\n") ? "\n" : ""
    const trail = after && !after.startsWith("\n") ? "\n" : ""
    const pre = `${before}${lead}\`\`\`\n`
    return done(`${pre}${mid}\n\`\`\`${trail}${after}`, pre.length, pre.length + mid.length)
  }

  const p = PREFIX[format]!
  const from = text.lastIndexOf("\n", start - 1) + 1
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end
  const nl = text.indexOf("\n", last)
  const to = nl < 0 ? text.length : nl
  const lines = text.slice(from, to).split("\n")
  // Blank lines stay as they are and don't count; a lone blank line (the caret on an empty line) is the target.
  const used = lines.some((l) => l.trim()) ? (l: string) => l.trim() !== "" : () => true
  const strip = lines.filter(used).every((l) => p.has.test(l))
  let firstDelta = 0
  let total = 0
  let n = 0
  const next = lines.map((l, i) => {
    if (used(l)) n++
    const out = !used(l) ? l : strip ? l.replace(p.has, "") : p.has.test(l) ? l : p.add(n) + l
    if (i === 0) firstDelta = out.length - l.length
    total += out.length - l.length
    return out
  })
  const s = Math.max(from, start + firstDelta)
  return done(text.slice(0, from) + next.join("\n") + text.slice(to), s, Math.max(s, end + total))
}
