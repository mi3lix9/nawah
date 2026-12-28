import { useMemo, useState } from "react"

type Ref = ((el: never) => unknown) | { current: unknown }

const attach = (refs: ReadonlyArray<Ref>, el: unknown) => {
  const undo = refs.map((ref) => {
    if (typeof ref === "function") return ref(el as never)
    ref.current = el
    return () => {
      ref.current = null
    }
  })
  return () => undo.forEach((f) => typeof f === "function" && f())
}

/**
 * Attaches refs to an element and leaves them there when it is taken away and given back at once. One gives an element
 * with `motion` a new ref on every draw, and React then calls the old one off and the new one on; a gesture attached anew
 * sets the row's style, and everything in it, a Bot's long answer too, gets its styles again.
 */
export const steady = () => {
  let at: { readonly refs: ReadonlyArray<Ref>; readonly el: unknown; undo: (() => void) | null; left: boolean } | null =
    null
  const end = (one: NonNullable<typeof at>) => {
    one.undo?.()
    one.undo = null
    if (at === one) at = null
  }
  return (...refs: ReadonlyArray<Ref>) =>
    (el: unknown) => {
      if (at && (at.el !== el || at.refs.some((ref, i) => ref !== refs[i]))) end(at)
      at ??= { refs, el, undo: attach(refs, el), left: false }
      at.left = false
      const mine = at
      return () => {
        mine.left = true
        queueMicrotask(() => mine.left && end(mine))
      }
    }
}

const web = process.env.ONE_PLATFORM === "web"

/**
 * Two refs on one element. `useGesture`'s ref must keep its identity: an inline `ref={(el) => …}` is a new one on every
 * render, and One then detaches the gesture under the finger, which never ends.
 */
export const useRefs = (a: Ref, b: Ref) => {
  const [keep] = useState(steady)
  return useMemo(() => (web ? keep(a, b) : (el: unknown) => attach([a, b], el)), [keep, a, b])
}
