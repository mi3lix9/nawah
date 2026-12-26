// The keyboard follows the panes: into one that opens over the rest, and back to what opened it when it closes.
import { useLayoutEffect, useRef } from "react"
import { type PaneId, PANES } from "./panes.ts"

const elementOf = (id: PaneId) => document.querySelector<HTMLElement>(`[data-pane="${id}"]`)

/** Folding or resizing the window (`panes`) opens nothing: the keyboard stays where it is. */
export const usePaneFocus = (top: PaneId, panes: number) => {
  const was = useRef(top)
  const stood = useRef(panes)
  const left = useRef(new Map<PaneId, HTMLElement>())
  useLayoutEffect(() => {
    const from = was.current
    const resized = stood.current !== panes
    was.current = top
    stood.current = panes
    if (from === top) return
    const active = document.activeElement
    if (active instanceof HTMLElement && elementOf(from)?.contains(active)) left.current.set(from, active)
    if (resized) return
    const back = PANES.indexOf(top) < PANES.indexOf(from) ? left.current.get(top) : undefined
    const pane = elementOf(top)
    // Something in the pane may have taken focus as it opened (a composer).
    if (pane?.contains(document.activeElement)) return
    ;(back?.isConnected && pane?.contains(back) ? back : pane)?.focus({ preventScroll: true })
  }, [top, panes])
}
