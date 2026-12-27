import { useCallback, useState } from "react"

const useSide = <A>(side: "width" | "height", first: A) => {
  const [size, setSize] = useState<number | A>(first)
  const ref = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return
      const read = () => setSize(Math.round(el.getBoundingClientRect()[side]))
      const seen = new ResizeObserver(read)
      seen.observe(el)
      read()
      return () => seen.disconnect()
    },
    [side],
  )
  return [size, ref] as const
}

/** An element's height as it changes, and the ref that reads it. `first`: what it will most likely be. */
export const useHeight = (first: number) => useSide<number>("height", first)

/** Its width; null until it is drawn. */
export const useWidth = () => useSide<null>("width", null)
