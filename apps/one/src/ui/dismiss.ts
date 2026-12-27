// What Esc (web) and Back (Android) close: the overlays drawn through `Layer`, topmost first. One key press closes
// one overlay, and while any is open Back no longer pops the screen behind it.
import { bindDismiss } from "./bindDismiss" // no extension: the platform file wins
import { useEffect, useRef } from "react"

const stack: Array<() => void> = []
let unbind: (() => void) | null = null

export const dismissTop = () => {
  const top = stack.at(-1)
  top?.()
  return top !== undefined
}

export const pushDismiss = (close: () => void) => {
  stack.push(close)
  unbind ??= bindDismiss(dismissTop)
  return () => {
    const i = stack.lastIndexOf(close)
    if (i >= 0) stack.splice(i, 1)
    if (stack.length === 0) {
      unbind?.()
      unbind = null
    }
  }
}

/** Closes this overlay on Esc or Back while it is mounted and on top. */
export const useDismiss = (onClose: () => void) => {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => pushDismiss(() => ref.current()), [])
}

/** The system's Back does what the page's own Back button does. Only Android's: on the web Esc is not Back. */
export const usePageBack = (onBack: (() => void) | undefined) => {
  const ref = useRef(onBack)
  ref.current = onBack
  const has = process.env.ONE_PLATFORM === "android" && onBack !== undefined
  useEffect(() => (has ? pushDismiss(() => ref.current?.()) : undefined), [has])
}
