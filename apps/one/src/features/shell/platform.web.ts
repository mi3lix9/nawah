// Browser-only parts of the chat list: absolute links, ⌘B, ⌘K.
import { useEffect, useRef } from "react"

/** An app path as a full URL for the clipboard. */
export const absoluteHref = (href: string) => new URL(href, location.href).href

/** ⌘K / Ctrl+K, and "/" where nothing is typed, open the search. In the message box ⌘K makes a link of chosen words. */
export const useFindShortcut = (open: () => void) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.isComposing) return
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]")
      const key = e.key.toLowerCase()
      const asks = (e.metaKey || e.ctrlKey) && !e.shiftKey ? key === "k" : key === "/" && !typing
      if (!asks || document.querySelector('[aria-modal="true"]')?.checkVisibility()) return
      e.preventDefault()
      open()
    }
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [open])
}

/** ⌘B / Ctrl+B anywhere (even while typing) runs `f`: keeps the chat list open or lets it shrink. */
export const useListShortcut = (f: () => void) => {
  const ref = useRef(f)
  ref.current = f
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault()
        ref.current()
      }
    }
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [])
}
