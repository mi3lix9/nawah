import { useEffect, useRef } from "react"

/** For the words that say what is wrong: they come into sight whenever `when` changes to something (an error, or how often
 *  its button was pressed). In a low window they may stand over the page's edge or under a sheet's button. What was wrong
 *  as the page opened doesn't move it: nobody has pressed anything yet. */
export const useInSight = <E extends HTMLElement>(when: string | number | null | undefined) => {
  const ref = useRef<E>(null)
  const was = useRef(when)
  useEffect(() => {
    if (was.current === when) return
    was.current = when
    if (when) ref.current?.scrollIntoView?.({ block: "nearest" })
  }, [when])
  return ref
}
