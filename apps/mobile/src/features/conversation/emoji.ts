// The emoji panel's pure parts: Backspace by grapheme, and the grid's rows with each section's scroll offset.
import { type Emoji, EMOJI_CATEGORIES, type Selection } from "@nawah/client"
import { t } from "../../i18n/index.ts"

export const EMOJI_COLS = 8
export const HEADER_H = 32
export const ROW_H = 44

/** Variation selector, keycap and skin tones belong to the emoji before them. */
const modifier = (cp: number) => cp === 0xfe0f || cp === 0x20e3 || (cp >= 0x1f3fb && cp <= 0x1f3ff)
const regional = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff
const ZWJ = 0x200d

/** Code points only: a ZWJ sequence (🧑‍💻), its skin tones and a flag (two regional letters) stay whole. */
export const lastGraphemeLengthFallback = (s: string): number => {
  const cps = Array.from(s, (ch) => ch.codePointAt(0)!)
  let i = cps.length - 1
  for (;;) {
    while (i > 0 && modifier(cps[i]!)) i--
    if (i > 1 && cps[i - 1] === ZWJ) i -= 2
    else break
  }
  if (i > 0 && regional(cps[i]!) && regional(cps[i - 1]!)) i--
  return String.fromCodePoint(...cps.slice(Math.max(i, 0))).length
}

type Segmenter = { segment: (s: string) => Iterable<{ segment: string }> }
const segmenter = (): Segmenter | null => {
  const S = (Intl as { Segmenter?: new (l?: string, o?: { granularity: "grapheme" }) => Segmenter }).Segmenter
  return S ? new S(undefined, { granularity: "grapheme" }) : null
}

const lastGraphemeLength = (s: string): number => {
  const seg = segmenter()
  if (!seg) return lastGraphemeLengthFallback(s)
  let last = ""
  for (const g of seg.segment(s)) last = g.segment
  return last.length
}

/** Backspace: deletes the selection, else the last character (whole emoji) before the caret. */
export const deleteBack = (text: string, sel: Selection | null): { readonly text: string; readonly sel: Selection } => {
  const end = Math.max(0, Math.min(sel?.end ?? text.length, text.length))
  const selStart = Math.max(0, Math.min(sel?.start ?? end, end))
  const start = selStart < end ? selStart : end - lastGraphemeLength(text.slice(0, end))
  return { text: text.slice(0, start) + text.slice(end), sel: { start, end: start } }
}

export type PanelRow =
  | { readonly kind: "header"; readonly key: string; readonly label: string }
  | { readonly kind: "emojis"; readonly key: string; readonly chars: ReadonlyArray<string> }

export interface PanelSection {
  readonly id: string
  readonly label: string
  readonly icon: string | null
  readonly chars: ReadonlyArray<string>
}

/** Recent (when there are any), then every category. */
export const panelSections = (recent: ReadonlyArray<string>): ReadonlyArray<PanelSection> => [
  ...(recent.length > 0 ? [{ id: "recent", label: t("emoji.recent"), icon: null, chars: recent }] : []),
  ...EMOJI_CATEGORIES.map((c) => ({ id: c.id, label: c.label, icon: c.icon, chars: c.emojis.map((e) => e.char) })),
]

const chunk = <A>(xs: ReadonlyArray<A>, n: number): ReadonlyArray<ReadonlyArray<A>> =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))

/** A header row and rows of `EMOJI_COLS` per section; `offsets[id]` is where its header starts. */
export const panelRows = (sections: ReadonlyArray<PanelSection>) => {
  const rows: Array<PanelRow> = []
  const offsets: Record<string, number> = {}
  let y = 0
  for (const s of sections) {
    offsets[s.id] = y
    rows.push({ kind: "header", key: s.id, label: s.label })
    y += HEADER_H
    chunk(s.chars, EMOJI_COLS).forEach((chars, i) => rows.push({ kind: "emojis", key: `${s.id}.${i}`, chars }))
    y += Math.ceil(s.chars.length / EMOJI_COLS) * ROW_H
  }
  return { rows, offsets }
}

/** Search results as rows, no headers. */
export const resultRows = (found: ReadonlyArray<Emoji>): ReadonlyArray<PanelRow> =>
  chunk(
    found.map((e) => e.char),
    EMOJI_COLS,
  ).map((chars, i) => ({ kind: "emojis", key: `found.${i}`, chars }))

/** `getItemLayout` for rows of either height. */
export const rowLayout = (rows: ReadonlyArray<PanelRow>, index: number) => {
  let offset = 0
  for (let i = 0; i < index; i++) offset += rows[i]!.kind === "header" ? HEADER_H : ROW_H
  return { length: rows[index]?.kind === "header" ? HEADER_H : ROW_H, offset, index }
}
