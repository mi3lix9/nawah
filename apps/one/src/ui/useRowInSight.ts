import { type RefObject, useEffect } from "react"

/** The open row of a list comes into sight whenever `open` is another one, also when a link opened its page. Not before the
 *  list has its height for two frames: with reduced motion the panes are drawn at once, and in a list that is still low or
 *  has no height any row is out of sight, so it would go to the top and hide what stands above it. */
export const useRowInSight = (list: RefObject<HTMLElement | null>, open: string | null) => {
  useEffect(() => {
    if (open === null) return
    let frame = 0
    let tries = 0
    let was = 0
    const show = () => {
      const height = list.current?.clientHeight ?? 0
      if ((height === 0 || height !== was) && ++tries < 60) {
        was = height
        frame = requestAnimationFrame(show)
        return
      }
      list.current?.querySelector?.("[aria-current]")?.scrollIntoView?.({ block: "nearest" })
    }
    show()
    return () => cancelAnimationFrame(frame)
  }, [list, open])
}
