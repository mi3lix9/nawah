// The live composer's styling: `highlightMarkdown` spans → flat runs of text, each with the style of every
// span over it. Pure, so the composer and the full editor stay thin.
import type { MarkSpan } from "@nawah/client"
import type { TextStyle } from "react-native"
import type { Colors } from "../../theme.ts"

export type Kind = MarkSpan["kind"]
export type Run = { readonly text: string; readonly kinds: ReadonlyArray<Kind> }

/** Cuts `text` at every span edge; each run lists the kinds covering it, outer spans first. */
export const markRuns = (text: string, spans: ReadonlyArray<MarkSpan>): ReadonlyArray<Run> => {
  const cuts = [...new Set([0, text.length, ...spans.flatMap((s) => [s.from, s.to])])]
    .filter((n) => n >= 0 && n <= text.length)
    .sort((a, b) => a - b)
  return cuts.slice(0, -1).map((from, i) => {
    const to = cuts[i + 1]!
    return { text: text.slice(from, to), kinds: spans.filter((s) => s.from <= from && s.to >= to).map((s) => s.kind) }
  })
}

type Palette = Pick<Colors, "muted" | "surface2" | "mention" | "accentSoft" | "accent">

/** A run's style. Markers stay in the text, dimmed. */
export const runStyle = (kinds: ReadonlyArray<Kind>, c: Palette): TextStyle => {
  const has = (k: Kind) => kinds.includes(k)
  return {
    ...((has("strong") || has("heading")) && { fontWeight: "700" }),
    ...(has("em") && { fontStyle: "italic" }),
    ...(has("del") && { textDecorationLine: "line-through" }),
    ...((has("code") || has("codeblock")) && { fontFamily: "monospace", backgroundColor: c.surface2 }),
    ...(has("link") && { color: c.accent }),
    ...(has("mention") && { color: c.mention, backgroundColor: c.accentSoft, fontWeight: "500" }),
    ...(has("marker") && { color: c.muted }),
  }
}

/** The `@handle`s the server resolved when the message was sent; any other `@word` is plain text. */
export const mentionHandles = (body: string, mentions: ReadonlyArray<{ start: number; end: number }>) =>
  new Set(mentions.map((m) => body.slice(m.start + 1, m.end).toLowerCase()))
