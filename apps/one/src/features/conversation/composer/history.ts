// Port of apps/web/src/features/conversation/history.ts: the composer's own undo/redo; the live editor redraws its text on each input, which loses the platform's.
export type Snap = { readonly text: string; readonly start: number; readonly end: number }
export type History = {
  readonly past: ReadonlyArray<Snap>
  readonly future: ReadonlyArray<Snap>
  /** When the last step was recorded, and whether it was typing: typing within a second joins it. */
  readonly at: number
  readonly typing: boolean
}

export const empty: History = { past: [], future: [], at: 0, typing: false }

/** Remembers `before`, the state an edit is about to replace, unless the edit continues a typing burst. */
export const record = (h: History, before: Snap, now: number, typing: boolean): History =>
  typing && h.typing && h.past.length > 0 && now - h.at < 1000
    ? { ...h, future: [], at: now }
    : { past: [...h.past, before].slice(-100), future: [], at: now, typing }

export const undo = (h: History, current: Snap) => {
  const snap = h.past.at(-1)
  return snap
    ? { snap, history: { past: h.past.slice(0, -1), future: [...h.future, current], at: 0, typing: false } }
    : null
}

export const redo = (h: History, current: Snap) => {
  const snap = h.future.at(-1)
  return snap
    ? { snap, history: { past: [...h.past, current], future: h.future.slice(0, -1), at: 0, typing: false } }
    : null
}

/** Pasted plain text in place of the selection, caret after it. */
export const paste = (s: Snap, pasted: string): Snap => {
  const text = pasted.replace(/\r\n?/g, "\n")
  const caret = s.start + text.length
  return { text: s.text.slice(0, s.start) + text + s.text.slice(s.end), start: caret, end: caret }
}
