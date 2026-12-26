/** What `useReducedMotion` says, while a component that calls it is mounted; null otherwise. */
let said: boolean | null = null
let readers = 0

/** A mounted reader of the system's setting; returns its removal. */
export const readerSays = (on: boolean) => {
  readers++
  said = on
  return () => {
    if (--readers === 0) said = null
  }
}

/** The system's Reduce Motion setting right now, outside React. */
export const reducedMotion = (): boolean =>
  said ?? globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false
