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
    const el = when ? ref.current : null
    if (!el?.scrollIntoView) return
    // Of several in a form, the first: that is where to begin.
    if ((el.closest("form")?.querySelector("[role=alert]") ?? el) !== el) return
    const show = () => el.scrollIntoView({ block: "nearest" })
    show()
    // The words' own font may come only now, and they may need another line in it.
    const again = setTimeout(show, 300)
    return () => clearTimeout(again)
  }, [when])
  return ref
}
