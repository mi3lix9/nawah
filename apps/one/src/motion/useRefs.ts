import { useCallback } from "react"

type Ref = ((el: never) => unknown) | { current: unknown }

/**
 * Two refs on one element. `useGesture`'s ref must keep its identity: an inline `ref={(el) => …}` is a new one on every
 * render, and One then detaches the gesture under the finger, which never ends.
 */
export const useRefs = (a: Ref, b: Ref) =>
  useCallback(
    (el: unknown) => {
      const undo = [a, b].map((ref) => {
        if (typeof ref === "function") return ref(el as never)
        ref.current = el
        return () => {
          ref.current = null
        }
      })
      return () => undo.forEach((f) => typeof f === "function" && f())
    },
    [a, b],
  )
