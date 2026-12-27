// The web composer's editor: a contenteditable whose text is always the Markdown source, restyled on each input with the caret kept at the same text offset. It reports facts; the
// Composer owns the draft. React renders the element only; its children are this file's.
import { highlightMarkdown } from "@nawah/client"
import { useEffect, useRef } from "react"
import { type EditorProps, formatForKey, runs, type Sel } from "./editing.ts"
import { empty, type History, paste, record, redo, type Snap, undo } from "./history.ts"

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

const readSel = (root: HTMLElement): Sel | null => {
  const s = getSelection()
  if (!s || s.rangeCount === 0 || !s.anchorNode || !s.focusNode || !root.contains(s.anchorNode)) return null
  const a = offsetOf(root, s.anchorNode, s.anchorOffset)
  const f = offsetOf(root, s.focusNode, s.focusOffset)
  return { start: Math.min(a, f), end: Math.max(a, f) }
}

const writeSel = (root: HTMLElement, sel: Sel) => {
  const [a, ao] = pointAt(root, sel.start)
  const [b, bo] = pointAt(root, sel.end)
  getSelection()?.setBaseAndExtent(a, ao, b, bo)
}

/** Redraws the text as styled spans. textContent only: never HTML. */
const paint = (root: HTMLElement, text: string, marks: EditorProps["marks"]) => {
  const frag = document.createDocumentFragment()
  for (const r of runs(text, [...highlightMarkdown(text), ...marks(text)])) {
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

type State = {
  key: string
  text: string
  composing: boolean
  /** Ending a composition on purpose: its compositionend is not an edit. */
  resetting: boolean
  /** Texts I reported that the Composer hasn't echoed back yet: not external changes. */
  echoes: Array<string>
  last: Sel
  histories: Map<string, History>
  history: History
  /** The text and caret before the next edit: what undo goes back to. */
  prev: Snap
}

export function LiveEditor(p: EditorProps) {
  const ref = useRef<HTMLDivElement>(null)
  const props = useRef(p)
  props.current = p
  const state = useRef<State | null>(null)

  useEffect(() => {
    const node = ref.current!
    const init = props.current
    const s: State = {
      key: init.draftKey,
      text: init.text,
      composing: false,
      resetting: false,
      echoes: [],
      last: { start: -1, end: -1 },
      histories: new Map(),
      history: empty,
      prev: { text: init.text, ...(init.sel ?? { start: init.text.length, end: init.text.length }) },
    }
    state.current = s
    const now = (): Snap => {
      const text = node.textContent ?? ""
      return { text, ...(readSel(node) ?? { start: text.length, end: text.length }) }
    }
    const report = () => {
      const sel = readSel(node)
      if (!sel) {
        // The selection left the editor: collapse, so the format menu closes.
        if (s.last.start !== s.last.end) props.current.onSelect({ start: s.last.end, end: s.last.end })
        s.last = { start: s.last.end, end: s.last.end }
        return
      }
      s.prev = { text: s.prev.text, ...sel }
      if (sel.start === s.last.start && sel.end === s.last.end) return
      s.last = sel
      props.current.onSelect(sel)
    }
    /** The caret stays in sight: the browser sees to that for its own typing, not for a text set here or wrapped anew. */
    const follow = () => {
      const sel = document.activeElement === node ? readSel(node) : null
      if (!sel || sel.start !== sel.end) return
      if (sel.end === (node.textContent ?? "").length) return void (node.scrollTop = node.scrollHeight)
      const caret = getSelection()!.getRangeAt(0).getBoundingClientRect()
      const box = node.getBoundingClientRect()
      if (caret.height === 0) return
      if (caret.bottom > box.bottom) node.scrollTop += caret.bottom - box.bottom
      else if (caret.top < box.top) node.scrollTop -= box.top - caret.top
    }
    const show = (snap: Snap) => {
      paint(node, snap.text, props.current.marks)
      writeSel(node, snap)
      follow()
      s.echoes.push(snap.text)
      s.prev = snap
      // The Composer drops the selection on each edit: report it again even if the offset didn't move.
      s.last = { start: -1, end: -1 }
      props.current.onInput(snap.text)
    }
    /** An edit made here; typing joins the burst before it in one undo step. */
    const settle = (snap: Snap, typing: boolean) => {
      s.history = record(s.history, s.prev, Date.now(), typing)
      show(snap)
    }
    const changed = () => settle(now(), true)
    // Plain text only, the newlines kept: the browser's own paste would put them in as <br>s.
    const onPaste = (e: ClipboardEvent) => {
      e.preventDefault()
      const text = e.clipboardData?.getData("text/plain") ?? ""
      if (text) settle(paste(now(), text), false)
    }
    const onInput = (e: Event) => {
      if (!s.composing && !(e as InputEvent).isComposing) changed()
    }
    const onCompositionStart = () => {
      s.composing = true
    }
    const onCompositionEnd = () => {
      s.composing = false
      if (!s.resetting) changed()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      const cur = props.current
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (e.key === "Escape") {
        if (cur.onEscape()) {
          e.preventDefault()
          e.stopPropagation()
        }
        return
      }
      if (mod && (k === "z" || (k === "y" && !e.shiftKey))) {
        e.preventDefault()
        const step = k === "z" && !e.shiftKey ? undo(s.history, now()) : redo(s.history, now())
        if (step) {
          s.history = step.history
          show(step.snap)
        }
        return
      }
      const at = now()
      const format = mod ? formatForKey(e.key, e.shiftKey, at.start !== at.end) : null
      if (format) {
        e.preventDefault()
        report()
        return cur.onFormat(format)
      }
      const enter = e.key === "Enter"
      if (cur.picking && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Tab" || (enter && !e.shiftKey))) {
        e.preventDefault()
        return cur.onKey(e.key)
      }
      // Telegram desktop: Up in an empty composer edits my last message.
      if (e.key === "ArrowUp" && !mod && !e.shiftKey && !e.altKey && !cur.multiline && node.textContent === "") {
        e.preventDefault()
        return cur.onKey(e.key)
      }
      if (!enter) return
      e.preventDefault()
      if (mod || (cur.enterSends && !e.shiftKey)) return cur.onSubmit()
      // A new line by hand: the browser's own is a <br>, which isn't in the text.
      settle(paste(now(), "\n"), true)
    }

    paint(node, init.text, init.marks)
    node.addEventListener("input", onInput)
    node.addEventListener("compositionstart", onCompositionStart)
    node.addEventListener("compositionend", onCompositionEnd)
    node.addEventListener("keydown", onKey)
    node.addEventListener("paste", onPaste)
    // Its own scroll height is how much text there is, whatever the box is cut to.
    const measure = () => props.current.onTall?.(node.scrollHeight > node.clientHeight + 4)
    const text = new MutationObserver(measure)
    text.observe(node, { childList: true, characterData: true, subtree: true })
    // The button for the full editor takes some of its width: the text wraps again.
    const size = new ResizeObserver(() => {
      measure()
      follow()
    })
    size.observe(node)
    document.addEventListener("selectionchange", report)
    // The full editor opens ready to type, with the caret where it was.
    if (init.multiline) {
      node.focus()
      writeSel(node, init.sel ?? { start: init.text.length, end: init.text.length })
    }
    return () => {
      node.removeEventListener("input", onInput)
      node.removeEventListener("compositionstart", onCompositionStart)
      node.removeEventListener("compositionend", onCompositionEnd)
      node.removeEventListener("keydown", onKey)
      node.removeEventListener("paste", onPaste)
      text.disconnect()
      size.disconnect()
      document.removeEventListener("selectionchange", report)
    }
  }, [])

  // The Composer's text: an echo of my own input, another draft (switched), or a change it made.
  useEffect(() => {
    const node = ref.current
    const s = state.current
    if (!node || !s) return
    const switched = p.draftKey !== s.key
    if (switched) {
      s.histories.set(s.key, s.history)
      s.history = s.histories.get(p.draftKey) ?? empty
    }
    const before = s.text
    s.key = p.draftKey
    s.text = p.text
    const echo = s.echoes.indexOf(p.text)
    if (echo >= 0) return void s.echoes.splice(0, echo + 1)
    // A redraw for anything else leaves the DOM alone: it may hold a word the keyboard is still composing.
    if (!switched && p.text === before) return
    if ((node.textContent ?? "") === p.text) return
    // The Composer changed the text (a format, a picked mention, a send): one undo step.
    if (!switched) s.history = record(s.history, s.prev, Date.now(), false)
    const sel = p.sel ?? { start: p.text.length, end: p.text.length }
    s.prev = { text: p.text, ...sel }
    // Repainting drops the keyboard's half-typed word without telling it, so it goes on editing its own copy and
    // garbles the text (Android). Blur ends the composition properly; focus starts it fresh.
    if (s.composing) {
      s.resetting = true
      node.blur()
      s.resetting = s.composing = false
    }
    paint(node, p.text, p.marks)
    if (p.quiet || (switched && document.activeElement !== node)) return
    node.focus()
    writeSel(node, sel)
  }, [p.draftKey, p.text, p.sel])

  // Reply, New thread, Mention: ready to type at the end. Again a frame later: a menu these come from hands focus
  // back to its trigger as it closes.
  useEffect(() => {
    const node = ref.current
    if (!p.focus || !node) return
    const go = () => {
      node.focus()
      const n = node.textContent?.length ?? 0
      writeSel(node, { start: n, end: n })
    }
    go()
    // On a slow page that frame comes late: whoever has gone on with a key or a press by then isn't called back.
    let gone = false
    const leave = () => {
      gone = true
    }
    addEventListener("keydown", leave, true)
    addEventListener("pointerdown", leave, true)
    const stop = () => {
      removeEventListener("keydown", leave, true)
      removeEventListener("pointerdown", leave, true)
    }
    const frame = requestAnimationFrame(() => {
      stop()
      if (!gone) go()
    })
    return () => {
      stop()
      cancelAnimationFrame(frame)
    }
  }, [p.focus])

  return (
    <div
      ref={ref}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      tabIndex={0}
      aria-multiline="true"
      aria-label={p.label}
      data-placeholder={p.placeholder}
      data-editor=""
      aria-autocomplete="list"
      aria-controls={p.listId ?? undefined}
      aria-activedescendant={p.activeId ?? undefined}
      onFocus={p.onFocus}
      // Empty, dir=auto is LTR and the placeholder reads backwards: follow the page until there is text.
      dir={p.text === "" ? undefined : "auto"}
      className={p.className}
    />
  )
}
