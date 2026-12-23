// Pure parts of apps/web/src/features/conversation/editor.ts, shared by the web and native editors.
import type { Format, MarkSpan } from "@nawah/client"

/** Cuts `text` where its spans start or end; each run carries every kind covering it, outermost first. */
export const runs = (text: string, spans: ReadonlyArray<MarkSpan>) => {
  const cuts = [...new Set([0, text.length, ...spans.flatMap((s) => [s.from, s.to])])].sort((a, b) => a - b)
  const out: Array<{ readonly text: string; readonly kinds: ReadonlyArray<MarkSpan["kind"]> }> = []
  for (let i = 0; i < cuts.length - 1; i++) {
    const [from, to] = [cuts[i]!, cuts[i + 1]!]
    out.push({
      text: text.slice(from, to),
      kinds: spans.filter((s) => s.from <= from && s.to >= to).map((s) => s.kind),
    })
  }
  return out
}

/** The format a ⌘/Ctrl shortcut applies: B, I, K, E, and ⇧X for strike. */
export const formatForKey = (key: string, shift: boolean): Format | null => {
  const k = key.toLowerCase()
  if (shift) return k === "x" ? "strike" : null
  return k === "b" ? "bold" : k === "i" ? "italic" : k === "k" ? "link" : k === "e" ? "code" : null
}

export type Sel = { readonly start: number; readonly end: number }

/** What the editor reports; the Composer owns the draft. */
export interface EditorProps {
  /** The draft: each one keeps its own undo history. */
  readonly draftKey: string
  readonly text: string
  /** Where to put the selection when the Composer changes the text (a format, a picked mention, an emoji). */
  readonly sel: Sel | null
  /** The mention picker is open: arrows, Tab and Enter go to it. */
  readonly picking: boolean
  /** The full editor: Enter is a new line, ⌘/Ctrl+Enter sends. */
  readonly multiline: boolean
  readonly placeholder: string
  /** The mention listbox's id while it shows. */
  readonly listId: string | null
  /** Bumped to take focus. */
  readonly focus: number
  readonly className: string
  /** The `:name:`s of a text that are stickers, to color them (the web's editor). */
  readonly stickersIn: (text: string) => ReadonlyArray<MarkSpan>
  readonly onInput: (text: string) => void
  /** The selection moved; `x`/`y` are its middle top, relative to the editor's parent (web only). */
  readonly onSelect: (start: number, end: number, x: number, y: number) => void
  readonly onFormat: (format: Format) => void
  /** ArrowDown, ArrowUp, Tab or Enter while picking. */
  readonly onKey: (key: string) => void
  readonly onSubmit: () => void
  /** Escape; true when it closed something (then it doesn't reach the page). */
  readonly onEscape: () => boolean
}
