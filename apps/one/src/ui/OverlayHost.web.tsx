import { useSyncExternalStore } from "react"

let host: HTMLElement | null = null
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f))

const attach = (el: HTMLElement | null) => {
  host = el
  for (const f of listeners) f()
}

/** Where every overlay draws (./Layer.web.tsx). Once, last in the root layout. */
export const OverlayHost = () => <div ref={attach} className="absolute inset-0" />

export const useOverlayHost = () =>
  useSyncExternalStore(
    subscribe,
    () => host,
    () => null,
  )
