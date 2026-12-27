// One message at a time is on the way of the Tab key: the last one on screen, or the one the arrows went to. From there
// the arrow keys walk the rest.
import { useSyncExternalStore } from "react"
import type { Where } from "../reveal.ts"

const stops: Record<Where, string | null> = { main: null, thread: null }
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

export const setTabStop = (pane: Where, messageId: string | null) => {
  if (stops[pane] === messageId) return
  stops[pane] = messageId
  listeners.forEach((l) => l())
}

export const useTabStop = (pane: Where, messageId: string) =>
  useSyncExternalStore(subscribe, () => stops[pane] === messageId)
