import { type Format, highlightMarkdown, type MarkSpan } from "@nawah/client"
import { Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import { empty, type History, paste, record, redo, type Snap, undo } from "./history.ts"

type Kind = MarkSpan["kind"]

/** Cuts `text` where its spans start or end; each run carries every kind covering it, outermost first. */
export const runs = (text: string, spans: ReadonlyArray<MarkSpan>) => {
  const cuts = [...new Set([0, text.length, ...spans.flatMap((s) => [s.from, s.to])])].sort((a, b) => a - b)
  const out: Array<{ readonly text: string; readonly kinds: ReadonlyArray<Kind> }> = []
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

export type EditorEvent =
  | { readonly _tag: "Input"; readonly text: string }
  | { readonly _tag: "Select"; readonly start: number; readonly end: number; readonly x: number; readonly y: number }
  | { readonly _tag: "Format"; readonly format: Format }
  | { readonly _tag: "Key"; readonly key: string }
  | { readonly _tag: "Submit" }

// ---- DOM: the text is the editor's textContent; offsets are counted in it ----------------

const offsetOf = (root: Node, node: Node, offset: number) => {
  const r = document.createRange()
  r.selectNodeContents(root)
  r.setEnd(node, offset)
  return r.toString().length
}

const pointAt = (root: Node, offset: number): [Node, number] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let last: [Node, number] = [root, 0]
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const n = t.textContent?.length ?? 0
    if (offset <= n) return [t, offset]
    offset -= n
    last = [t, n]
  }
  return last
}

const readSel = (root: HTMLElement) => {
  const s = getSelection()
  if (!s || s.rangeCount === 0 || !s.anchorNode || !s.focusNode || !root.contains(s.anchorNode)) return null
  const a = offsetOf(root, s.anchorNode, s.anchorOffset)
  const f = offsetOf(root, s.focusNode, s.focusOffset)
  return { start: Math.min(a, f), end: Math.max(a, f) }
}

const writeSel = (root: HTMLElement, sel: { readonly start: number; readonly end: number }) => {
  const [a, ao] = pointAt(root, sel.start)
  const [b, bo] = pointAt(root, sel.end)
  getSelection()?.setBaseAndExtent(a, ao, b, bo)
}

/** Redraws the text as styled spans. textContent only: never HTML. */
const paint = (root: HTMLElement, text: string) => {
  const frag = document.createDocumentFragment()
  for (const r of runs(text, highlightMarkdown(text))) {
    if (r.kinds.length === 0) frag.append(r.text)
    else {
      const span = document.createElement("span")
      span.className = r.kinds.map((k) => `md-${k}`).join(" ")
      span.textContent = r.text
      frag.append(span)
    }
  }
  // A trailing newline needs something after it to show its empty line.
  if (text.endsWith("\n")) frag.append(document.createElement("br"))
  root.replaceChildren(frag)
}

/**
 * The live Markdown editor: a contenteditable whose text is always the Markdown source, restyled on
 * each input with the caret kept at the same text offset. It reports facts; the Model owns the draft.
 */
export const LiveEditor = Mount.makeStream(
  "LiveEditor",
  {
    args: {
      /** The draft: each one keeps its own undo history. */
      key: Schema.String,
      text: Schema.String,
      /** Where to put the selection when the Model changes the text (a format, a picked mention). */
      sel: Schema.NullOr(Schema.Struct({ start: Schema.Number, end: Schema.Number })),
      /** The mention picker is open: arrows, Tab and Enter go to it. */
      picking: Schema.Boolean,
      /** The full editor: Enter is a new line, ⌘/Ctrl+Enter sends. */
      multiline: Schema.Boolean,
    },
  },
  (node: HTMLElement, args, changes) =>
    Stream.callback<EditorEvent>(
      Effect.fnUntraced(function* (queue) {
        const emit = (e: EditorEvent) => Queue.offerUnsafe(queue, e)
        let current = args
        let composing = false
        // Ending a composition on purpose: its compositionend is not an edit.
        let resetting = false
        // Texts I reported that the Model hasn't echoed back yet: not external changes.
        const echoes: Array<string> = []
        let last = { start: -1, end: -1 }
        const histories = new Map<string, History>()
        let history = empty
        // The text and caret before the next edit: what undo goes back to.
        let prev: Snap = { text: args.text, ...(args.sel ?? { start: args.text.length, end: args.text.length }) }
        const now = (): Snap => {
          const text = node.textContent ?? ""
          return { text, ...(readSel(node) ?? { start: text.length, end: text.length }) }
        }

        const report = () => {
          const sel = readSel(node)
          if (!sel) {
            // The selection left the editor: collapse, so the format menu closes.
            if (last.start !== last.end) emit({ _tag: "Select", start: last.end, end: last.end, x: 0, y: 0 })
            last = { start: last.end, end: last.end }
            return
          }
          prev = { text: prev.text, ...sel }
          if (sel.start === last.start && sel.end === last.end) return
          last = sel
          const box = node.parentElement!.getBoundingClientRect()
          const r = getSelection()!.getRangeAt(0).getBoundingClientRect()
          emit({ _tag: "Select", ...sel, x: r.left + r.width / 2 - box.left, y: r.top - box.top })
        }
        const show = (s: Snap) => {
          paint(node, s.text)
          writeSel(node, s)
          echoes.push(s.text)
          prev = s
          // The Model drops the selection on each edit: report it again even if the offset didn't move.
          last = { start: -1, end: -1 }
          emit({ _tag: "Input", text: s.text })
        }
        /** An edit made here; typing joins the burst before it in one undo step. */
        const settle = (s: Snap, typing: boolean) => {
          history = record(history, prev, Date.now(), typing)
          show(s)
        }
        const changed = () => settle(now(), true)
        // Plain text only, the newlines kept: the browser's own paste would put them in as <br>s.
        const onPaste = (e: ClipboardEvent) => {
          e.preventDefault()
          const text = e.clipboardData?.getData("text/plain") ?? ""
          if (text) settle(paste(now(), text), false)
        }
        const onInput = (e: Event) => {
          if (!composing && !(e as InputEvent).isComposing) changed()
        }
        const onCompositionStart = () => {
          composing = true
        }
        const onCompositionEnd = () => {
          composing = false
          if (!resetting) changed()
        }
        const onKey = (e: KeyboardEvent) => {
          if (e.isComposing || e.keyCode === 229) return
          const mod = e.metaKey || e.ctrlKey
          const k = e.key.toLowerCase()
          if (mod && (k === "z" || (k === "y" && !e.shiftKey))) {
            e.preventDefault()
            const step = k === "z" && !e.shiftKey ? undo(history, now()) : redo(history, now())
            if (step) {
              history = step.history
              show(step.snap)
            }
            return
          }
          const format = mod ? formatForKey(e.key, e.shiftKey) : null
          if (format) {
            e.preventDefault()
            report()
            return emit({ _tag: "Format", format })
          }
          const enter = e.key === "Enter"
          if (
            current.picking &&
            (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Tab" || (enter && !e.shiftKey))
          ) {
            e.preventDefault()
            return emit({ _tag: "Key", key: e.key })
          }
          // Telegram desktop: Up in an empty composer edits my last message.
          if (
            e.key === "ArrowUp" &&
            !mod &&
            !e.shiftKey &&
            !e.altKey &&
            !current.multiline &&
            node.textContent === ""
          ) {
            e.preventDefault()
            return emit({ _tag: "Key", key: e.key })
          }
          if (!enter) return
          e.preventDefault()
          if (current.multiline ? mod : !e.shiftKey) return emit({ _tag: "Submit" })
          // A new line by hand: the browser's own is a <br>, which isn't in the text.
          settle(paste(now(), "\n"), true)
        }

        paint(node, args.text)
        node.addEventListener("input", onInput)
        node.addEventListener("compositionstart", onCompositionStart)
        node.addEventListener("compositionend", onCompositionEnd)
        node.addEventListener("keydown", onKey)
        node.addEventListener("paste", onPaste)
        document.addEventListener("selectionchange", report)
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            node.removeEventListener("input", onInput)
            node.removeEventListener("compositionstart", onCompositionStart)
            node.removeEventListener("compositionend", onCompositionEnd)
            node.removeEventListener("keydown", onKey)
            node.removeEventListener("paste", onPaste)
            document.removeEventListener("selectionchange", report)
          }),
        )
        // The full editor opens ready to type, with the caret where it was.
        if (args.multiline) {
          node.focus()
          writeSel(node, args.sel ?? { start: args.text.length, end: args.text.length })
        }

        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            const switched = next.key !== current.key
            if (switched) {
              histories.set(current.key, history)
              history = histories.get(next.key) ?? empty
            }
            const before = current.text
            current = next
            const echo = echoes.indexOf(next.text)
            if (echo >= 0) return void echoes.splice(0, echo + 1)
            // A redraw for anything else (live status, a resize) leaves the DOM alone: it may hold a word the
            // keyboard is still composing, which isn't in the Model yet.
            if (!switched && next.text === before) return
            if ((node.textContent ?? "") === next.text) return
            // The Model changed the text (a format, a picked mention, a send): one undo step.
            if (!switched) history = record(history, prev, Date.now(), false)
            const sel = next.sel ?? { start: next.text.length, end: next.text.length }
            prev = { text: next.text, ...sel }
            // Repainting drops the keyboard's half-typed word without telling it, so it goes on editing its own
            // copy and garbles the text (Android). Blur ends the composition properly; focus starts it fresh.
            if (composing) {
              resetting = true
              node.blur()
              resetting = composing = false
            }
            paint(node, next.text)
            node.focus()
            writeSel(node, sel)
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)
