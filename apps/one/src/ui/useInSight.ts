import { useEffect, useRef } from "react"

/** For the words that say what is wrong: they come into sight whenever `when` changes to something (an error, or how often
 *  its button was pressed). In a low window they may stand over the page's edge or under a sheet's button. */
export const useInSight = <E extends HTMLElement>(when: string | number | null | undefined) => {
  const ref = useRef<E>(null)
  useEffect(() => {
    if (when) ref.current?.scrollIntoView?.({ block: "nearest" })
  }, [when])
  return ref
}
