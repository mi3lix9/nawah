// A tap on the open tab brings its list back to the top.
import { useEffect, useRef } from "react"
import { reducedMotion } from "../../motion/index.ts"
import type { Tab } from "./tabs.ts"

const tops = new Map<Tab, () => void>()

export const listToTop = (tab: Tab) => tops.get(tab)?.()

/** For the element of `tab`'s list that scrolls. */
export const useListTop = (tab: Tab) => {
  const list = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const go = () => list.current?.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" })
    tops.set(tab, go)
    return () => void tops.delete(tab)
  }, [tab])
  return list
}
