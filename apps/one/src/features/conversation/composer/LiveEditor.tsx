// The composer's editor on Android and iOS (the web's is LiveEditor.web.tsx): a textarea holding the Markdown source, with
// the same undo history, plain-text paste, shortcuts and list keys. Not colored as you type: a textarea has one color.
// Its height is its text's: the same text stands behind it, unseen, and One's textarea has no height of its own.
import { useEffect, useRef, useState } from "react"
import { t } from "../../../i18n.ts"
import { cn } from "../../../ui/index.ts"
import { useHeight } from "../useHeight.ts"
import { type EditorProps, formatForKey } from "./editing.ts"
import { emptied } from "./emptied" // no extension: the platform file wins
import { empty, type History, paste, record, redo, type Snap, undo } from "./history.ts"

type Field = { value: string; selectionStart: number | null; selectionEnd: number | null } & {
  setSelectionRange(start: number, end: number): void
  focus(): void
}

/** iOS puts an Arabic hint on the left until somebody writes: there the one behind the field is seen, and the field has none. */
const IOS = process.env.ONE_PLATFORM === "ios"

/** The phone sets a line with Arabic in it a quarter higher than one without: 30 for 24, measured. */
const lineOf = (text: string) => (/[\u0600-\u06ff]/.test(text) ? "calc(var(--write-line) * 1.25)" : "var(--write-line)")

export function LiveEditor(p: EditorProps) {
  const ref = useRef<Field | null>(null)
  const s = useRef({
    key: p.draftKey,
    mine: p.text,
    history: empty as History,
    prev: { text: p.text, start: p.text.length, end: p.text.length } as Snap,
    histories: new Map<string, History>(),
  })

  const snap = (text: string): Snap => {
    const f = ref.current
    return { text, start: f?.selectionStart ?? text.length, end: f?.selectionEnd ?? text.length }
  }
  const put = (sel: { start: number; end: number }) =>
    p.quiet ||
    // A frame later: the field echoes the new text first and would move the caret back.
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(sel.start, sel.end)
    })
  const show = (next: Snap) => {
    s.current.mine = next.text
    s.current.prev = next
    p.onInput(next.text)
    put(next)
  }

  // Another draft (its own history), or a change the Composer made (one undo step).
  useEffect(() => {
    const c = s.current
    if (p.draftKey !== c.key) {
      c.histories.set(c.key, c.history)
      c.history = c.histories.get(p.draftKey) ?? empty
      c.key = p.draftKey
    } else if (p.text !== c.mine) {
      c.history = record(c.history, c.prev, Date.now(), false)
      const sel = p.sel ?? { start: p.text.length, end: p.text.length }
      c.prev = { text: p.text, ...sel }
      put(sel)
    }
    c.mine = p.text
  }, [p.draftKey, p.text, p.sel])

  const before = useRef(p.text)
  useEffect(() => {
    const was = before.current
    before.current = p.text
    return p.text === "" && was !== "" ? emptied(was) : undefined
  }, [p.text])

  useEffect(() => {
    if (!p.focus) return
    put({ start: p.text.length, end: p.text.length })
  }, [p.focus])

  // The long message window opens ready to type.
  useEffect(() => {
    if (p.multiline) put(p.sel ?? { start: p.text.length, end: p.text.length })
  }, [])

  const select = () => {
    const f = ref.current
    if (!f) return
    const sel = { start: f.selectionStart ?? 0, end: f.selectionEnd ?? 0 }
    s.current.prev = { text: s.current.prev.text, ...sel }
    p.onSelect(sel)
  }

  const [whole, wholeRef] = useHeight(0)
  const [shown, shownRef] = useHeight(0)
  const tall = shown > 0 && whole > shown + 4
  // A placeholder of two lines (a long name, large text) would be cut: then it is the short one, and the label keeps the name.
  const [hint, hintRef] = useHeight(0)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    if (p.text === "" && whole > 0 && hint > 0) setNarrow(hint > whole * 1.4)
  }, [p.text, whole, hint])
  useEffect(() => p.onTall?.(tall), [tall])

  return (
    <div ref={shownRef} className={cn(p.className, "relative overflow-hidden p-0")}>
      <div
        ref={wholeRef}
        aria-hidden="true"
        dir={p.text === "" ? undefined : "auto"}
        className="pointer-events-none px-1.5 py-2.5 whitespace-pre-wrap wrap-anywhere opacity-0"
        style={{ lineHeight: lineOf(p.text) }}
      >
        {/* A last empty line has a height too. */}
        {`${p.text}\u200b`}
      </div>
      {p.text === "" ? (
        <div
          ref={hintRef}
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 px-1.5 py-2.5 whitespace-pre-wrap wrap-anywhere",
            IOS && !narrow ? "text-muted" : "opacity-0",
          )}
          style={{ lineHeight: lineOf(p.placeholder) }}
        >
          {p.placeholder}
        </div>
      ) : null}
      <textarea
        ref={(el) => {
          ref.current = el as unknown as Field | null
        }}
        value={p.text}
        aria-label={p.label}
        placeholder={narrow ? t("write.here") : IOS ? "" : p.placeholder}
        dir={p.text === "" ? undefined : "auto"}
        className="absolute inset-0 h-full w-full resize-none bg-transparent px-1.5 py-2.5 text-ink placeholder:text-muted"
        onFocus={p.onFocus}
        onChange={(e) => {
          const text = (e.target as unknown as Field).value
          const c = s.current
          c.history = record(c.history, c.prev, Date.now(), true)
          c.mine = text
          c.prev = snap(text)
          p.onInput(text)
        }}
        onSelect={select}
        onPaste={(e) => {
          const text = e.clipboardData?.getData("text/plain") ?? ""
          if (!text) return
          e.preventDefault()
          const c = s.current
          c.history = record(c.history, c.prev, Date.now(), false)
          show(paste(snap(p.text), text))
        }}
        onKeyDown={(e) => {
          const mod = e.metaKey || e.ctrlKey
          const k = e.key.toLowerCase()
          if (e.key === "Escape") {
            if (p.onEscape()) e.preventDefault()
            return
          }
          if (mod && (k === "z" || (k === "y" && !e.shiftKey))) {
            e.preventDefault()
            const c = s.current
            const step = k === "z" && !e.shiftKey ? undo(c.history, snap(p.text)) : redo(c.history, snap(p.text))
            if (step) {
              c.history = step.history
              show(step.snap)
            }
            return
          }
          const at = snap(p.text)
          const format = mod ? formatForKey(e.key, e.shiftKey, at.start !== at.end) : null
          if (format) {
            e.preventDefault()
            select()
            return p.onFormat(format)
          }
          const enter = e.key === "Enter"
          if (
            p.picking &&
            (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Tab" || (enter && !e.shiftKey))
          ) {
            e.preventDefault()
            return p.onKey(e.key)
          }
          // Telegram desktop (a hardware keyboard): Up in an empty composer edits my last message.
          if (e.key === "ArrowUp" && !mod && !e.shiftKey && !e.altKey && !p.multiline && p.text === "") {
            e.preventDefault()
            return p.onKey(e.key)
          }
          if (enter && (mod || (p.enterSends && !e.shiftKey))) {
            e.preventDefault()
            p.onSubmit()
          }
        }}
      />
    </div>
  )
}
