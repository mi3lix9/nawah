// What the web editor (LiveEditor.web.tsx) and the native one share. Pure.
import type { Format, MarkSpan } from "@nawah/client"

/** `over`: past what one message holds. */
/** `over`: past the limit. `unknown`: an @word that names nobody. */
export type Mark = Omit<MarkSpan, "kind"> & { readonly kind: MarkSpan["kind"] | "over" | "unknown" }

/** Cuts `text` where its spans start or end; each run carries every kind covering it, outermost first. */
export const runs = (text: string, spans: ReadonlyArray<Mark>) => {
  const cuts = [...new Set([0, text.length, ...spans.flatMap((s) => [s.from, s.to])])].sort((a, b) => a - b)
  const out: Array<{ readonly text: string; readonly kinds: ReadonlyArray<Mark["kind"]> }> = []
  for (let i = 0; i < cuts.length - 1; i++) {
    const [from, to] = [cuts[i]!, cuts[i + 1]!]
    out.push({
      text: text.slice(from, to),
      kinds: spans.filter((s) => s.from <= from && s.to >= to).map((s) => s.kind),
    })
  }
  return out
}

/** The format a ⌘/Ctrl shortcut applies: B, I, K, E, and ⇧X for strike. K makes a link of the `chosen` words; without
 *  any it stays the search's. */
export const formatForKey = (key: string, shift: boolean, chosen: boolean): Format | null => {
  const k = key.toLowerCase()
  if (shift) return k === "x" ? "strike" : null
  return k === "b" ? "bold" : k === "i" ? "italic" : k === "k" && chosen ? "link" : k === "e" ? "code" : null
}

export type Sel = { readonly start: number; readonly end: number }

/** What the editor reports; the Composer owns the draft. */
export interface EditorProps {
  /** The draft: each one keeps its own undo history. */
  readonly draftKey: string
  readonly text: string
  /** Where to put the selection when the Composer changes the text (a format, a picked mention, an emoji). */
  readonly sel: Sel | null
  /** A list is open: arrows, Tab and Enter go to it. */
  readonly picking: boolean
  /** The long message window: it opens ready to type. */
  readonly multiline: boolean
  /** Enter sends and Shift+Enter is a new line; else Enter is a new line, and ⌘/Ctrl+Enter sends. */
  readonly enterSends: boolean
  /** Its name; `placeholder` shows while it is empty. */
  readonly label: string
  readonly placeholder: string
  /** The open list's id, and its picked row's. */
  readonly listId: string | null
  readonly activeId: string | null
  /** Bumped to take focus. */
  readonly focus: number
  /** Something else has the keyboard (the emoji panel, the long message window): a new text doesn't take it back. */
  readonly quiet: boolean
  readonly className: string
  /** What is colored besides the Markdown (the web's editor). */
  readonly marks: (text: string) => ReadonlyArray<Mark>
  readonly onInput: (text: string) => void
  readonly onSelect: (sel: Sel) => void
  readonly onFocus: () => void
  /** Whether there is more text than fits. */
  readonly onTall?: (tall: boolean) => void
  readonly onFormat: (format: Format) => void
  /** ArrowDown, ArrowUp, Tab or Enter while picking; ArrowUp in an empty editor. */
  readonly onKey: (key: string) => void
  readonly onSubmit: () => void
  /** Escape; true when it closed something (then it doesn't reach the page). */
  readonly onEscape: () => boolean
}
