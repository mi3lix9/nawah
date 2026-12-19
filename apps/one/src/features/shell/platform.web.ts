// Browser-only parts of the chat list: the row swipe (apps/web/src/platform/swipe.ts), absolute links, ⌘B.
import { useEffect, useRef } from "react"

const LOCK = 10

/**
 * A touch swipe toward the line's end (Telegram / iOS Mail): the row follows the finger along the inline axis, and a
 * release past `threshold` px calls `onSwipe`. A vertical move first leaves the scroll to the list. Mouse and pen are
 * ignored. Returns a ref callback; `enabled` false makes it inert.
 */
export const useSwipeToEnd = (enabled: boolean, onSwipe: () => void, threshold = 72) => {
  const current = useRef({ enabled, onSwipe })
  current.current = { enabled, onSwipe }
  return (node: HTMLElement | null) => {
    if (!node) return
    let start: { x: number; y: number } | null = null
    let locked = false
    let dx = 0
    let armed = false
    const rtl = () => getComputedStyle(node).direction === "rtl"
    const reset = () => {
      node.style.transition = "transform 160ms ease-out"
      node.style.transform = ""
      start = null
      locked = false
      dx = 0
      armed = false
    }
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0]
      if (e.touches.length !== 1 || !t) return reset()
      start = { x: t.clientX, y: t.clientY }
    }
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (!start || !t) return
      const mx = t.clientX - start.x
      const my = t.clientY - start.y
      if (!locked) {
        if (Math.abs(my) > LOCK && Math.abs(my) > Math.abs(mx)) return reset()
        if (Math.abs(mx) < LOCK || Math.abs(mx) < Math.abs(my) * 1.5) return
        locked = true
      }
      const along = rtl() ? -mx : mx
      dx = along > 0 && current.current.enabled ? along : 0
      e.preventDefault()
      const past = dx >= threshold
      if (past !== armed) {
        armed = past
        if (past) navigator.vibrate?.(8)
      }
      // Past the threshold it resists, so the finger feels where it counts.
      const shown = Math.min(dx, threshold + (dx - threshold) / 4)
      node.style.transition = "none"
      node.style.transform = `translateX(${rtl() ? -shown : shown}px)`
    }
    const onEnd = () => {
      if (locked && dx >= threshold) current.current.onSwipe()
      if (start) reset()
    }
    node.style.touchAction = "pan-y pinch-zoom"
    node.addEventListener("touchstart", onStart, { passive: true, capture: true })
    node.addEventListener("touchmove", onMove, { passive: false, capture: true })
    node.addEventListener("touchend", onEnd, { capture: true })
    node.addEventListener("touchcancel", reset, { capture: true })
    // A long press opened the menu: the rest of that touch belongs to it.
    node.addEventListener("contextmenu", reset, { capture: true })
    return () => {
      node.removeEventListener("touchstart", onStart, { capture: true })
      node.removeEventListener("touchmove", onMove, { capture: true })
      node.removeEventListener("touchend", onEnd, { capture: true })
      node.removeEventListener("touchcancel", reset, { capture: true })
      node.removeEventListener("contextmenu", reset, { capture: true })
    }
  }
}

/**
 * A touch swipe across the whole list (Telegram's folder change): a mostly sideways move of 60px or more calls
 * `onSwipe(1)` toward the next folder (finger to the start side) or `onSwipe(-1)` toward the previous one. A swipe toward
 * the end that starts on a row with swipe-to-read (`data-swipe-read`) is left to that row.
 */
export const useSwipeSideways = (enabled: boolean, onSwipe: (dir: 1 | -1) => void) => {
  const current = useRef({ enabled, onSwipe })
  current.current = { enabled, onSwipe }
  return (node: HTMLElement | null) => {
    if (!node) return
    let start: { x: number; y: number; onRead: boolean } | null = null
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0]
      start =
        e.touches.length === 1 && t
          ? {
              x: t.clientX,
              y: t.clientY,
              onRead: e.target instanceof Element && e.target.closest("[data-swipe-read]") !== null,
            }
          : null
    }
    const onEnd = (e: TouchEvent) => {
      const t = e.changedTouches[0]
      const s = start
      start = null
      if (!s || !t || !current.current.enabled) return
      const mx = t.clientX - s.x
      const my = t.clientY - s.y
      if (Math.abs(mx) < 60 || Math.abs(mx) < Math.abs(my) * 2) return
      const towardEnd = getComputedStyle(node).direction === "rtl" ? mx < 0 : mx > 0
      if (towardEnd && s.onRead) return
      current.current.onSwipe(towardEnd ? -1 : 1)
    }
    const onCancel = () => (start = null)
    node.addEventListener("touchstart", onStart, { passive: true })
    node.addEventListener("touchend", onEnd, { passive: true })
    node.addEventListener("touchcancel", onCancel, { passive: true })
    return () => {
      node.removeEventListener("touchstart", onStart)
      node.removeEventListener("touchend", onEnd)
      node.removeEventListener("touchcancel", onCancel)
    }
  }
}

/** An app path as a full URL for the clipboard. */
export const absoluteHref = (href: string) => new URL(href, location.href).href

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
