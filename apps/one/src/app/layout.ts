// The one place that reads the window's size (specs/ui/SPEC.md §2). The rule is in ./layoutRule.ts.
import { useWindowSize } from "one"
import { useMemo } from "react"
import { type Layout, layoutOf } from "./layoutRule.ts"
import { useUi } from "./ui.ts"

export * from "./layoutRule.ts"

/** One 3.11.1 reports no fold on Android and none on the web, so nothing passes one yet: unfolding is a resize. */
export const useLayout = (): Layout => {
  const { width, height } = useWindowSize()
  const list = useUi((u) => u.listWidth)
  const side = useUi((u) => u.sideWidth)
  return useMemo(() => layoutOf({ width, height }, { list, side }), [width, height, list, side])
}

/** One pane at a time. */
export const useMobile = () => useLayout().panes === 1
