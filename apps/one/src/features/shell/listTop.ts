// A tap on the open tab brings its list back to the top.
import { useEffect, useRef } from "react"
import { reducedMotion } from "../../motion/index.ts"
import type { Tab } from "./tabs.ts"

const tops = new Map<Tab, () => void>()

export const listToTop = (tab: Tab) => tops.get(tab)?.()

/** `go` brings `tab`'s list to its top. */
export const useListTopBy = (tab: Tab, go: () => void) => {
  const latest = useRef(go)
  latest.current = go
  useEffect(() => {
    const run = () => latest.current()
    tops.set(tab, run)
    return () => void tops.delete(tab)
  }, [tab])
}

/** For the element of `tab`'s list that scrolls. */
export const useListTop = (tab: Tab) => {
  const list = useRef<HTMLElement | null>(null)
  useListTopBy(tab, () => list.current?.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" }))
  return list
}
