import { type RefObject, useEffect } from "react"

/** The open row of a list comes into sight whenever `open` is another one, also when a link opened its page. Not before the
 *  list has its height: with reduced motion the panes are drawn at once, and in a list of no height any row is out of sight,
 *  so it would go to the top and hide what stands above it. */
export const useRowInSight = (list: RefObject<HTMLElement | null>, open: string | null) => {
  useEffect(() => {
    if (open === null) return
    let frame = 0
    let tries = 0
    const show = () => {
      const box = list.current
      if (box && box.clientHeight === 0 && ++tries < 60) return void (frame = requestAnimationFrame(show))
      box?.querySelector?.("[aria-current]")?.scrollIntoView?.({ block: "nearest" })
    }
    show()
    return () => cancelAnimationFrame(frame)
  }, [list, open])
}
