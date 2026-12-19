// The native composer's editor (the web's is LiveEditor.web.tsx): a textarea holding the Markdown source, with the
// same undo history, plain-text paste, shortcuts and mention keys. Enter is a new line (phone keyboards);
// ⌘/Ctrl+Enter or the send button sends. Not styled as you type: a textarea draws one style.
import { useEffect, useRef } from "react"
import { type EditorProps, formatForKey } from "./editing.ts"
import { empty, type History, paste, record, redo, type Snap, undo } from "./history.ts"

type Field = { value: string; selectionStart: number | null; selectionEnd: number | null } & {
  setSelectionRange(start: number, end: number): void
  focus(): void
}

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

  useEffect(() => {
    if (!p.focus) return
    put({ start: p.text.length, end: p.text.length })
  }, [p.focus])

  const select = () => {
    const f = ref.current
    if (!f) return
    s.current.prev = { text: s.current.prev.text, start: f.selectionStart ?? 0, end: f.selectionEnd ?? 0 }
    p.onSelect(f.selectionStart ?? 0, f.selectionEnd ?? 0, 0, 0)
  }

  return (
    <textarea
      ref={(el) => {
        ref.current = el as unknown as Field | null
      }}
      value={p.text}
      rows={p.multiline ? 12 : Math.min(8, p.text.split("\n").length)}
      aria-label={p.placeholder}
      placeholder={p.placeholder}
      aria-controls={p.listId ?? undefined}
      aria-expanded={p.listId ? "true" : "false"}
      dir={p.text === "" ? undefined : "auto"}
      className={`${p.className} resize-none bg-transparent text-[var(--ink)] placeholder:text-[var(--muted)]`}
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
        const format = mod ? formatForKey(e.key, e.shiftKey) : null
        if (format) {
          e.preventDefault()
          select()
          return p.onFormat(format)
        }
        const enter = e.key === "Enter"
        if (p.picking && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Tab" || (enter && !e.shiftKey))) {
          e.preventDefault()
          return p.onKey(e.key)
        }
        // Telegram desktop (a hardware keyboard): Up in an empty composer edits my last message.
        if (e.key === "ArrowUp" && !mod && !e.shiftKey && !e.altKey && !p.multiline && p.text === "") {
          e.preventDefault()
          return p.onKey(e.key)
        }
        if (enter && mod) {
          e.preventDefault()
          p.onSubmit()
        }
      }}
    />
  )
}
