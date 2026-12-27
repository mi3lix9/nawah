import { useCallback, useState } from "react"

/** An element's height as it changes, and the ref that reads it. `first`: what it will most likely be. */
export const useHeight = (first: number) => {
  const [height, setHeight] = useState(first)
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return
    const read = () => setHeight(Math.round(el.getBoundingClientRect().height))
    const seen = new ResizeObserver(read)
    seen.observe(el)
    read()
    return () => seen.disconnect()
  }, [])
  return [height, ref] as const
}
