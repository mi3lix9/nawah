// Where the notices draw: in the sheet, menu or dialog on top, which keeps room for them, or over the page when nothing
// is open. In it, because its focus stays inside: from anywhere else no key reaches Undo.
import { useLayoutEffect, useId, useSyncExternalStore } from "react"

let open: ReadonlyArray<string> = []
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f))
const set = (next: ReadonlyArray<string>) => {
  open = next
  for (const f of listeners) f()
}

/** For what is open: the notices are its to draw, as long as nothing opens over it. */
export const useNoticePlace = (isOpen: boolean): boolean => {
  const id = useId()
  useLayoutEffect(() => {
    if (!isOpen) return
    set([...open, id])
    return () => set(open.filter((x) => x !== id))
  }, [isOpen, id])
  return useSyncExternalStore(
    subscribe,
    () => isOpen && open.at(-1) === id,
    () => false,
  )
}

/** Something open draws them. */
export const useNoticesHeld = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => open.length > 0,
    () => false,
  )
