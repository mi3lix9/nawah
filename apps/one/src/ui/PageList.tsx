import type { VirtualListProps } from "one"
import * as UI from "one/ui"
import { type ReactNode, useCallback } from "react"
import { useCovered } from "./behind" // no extension: the platform file wins

const ANDROID = process.env.ONE_PLATFORM === "android"

class End {
  constructor(readonly node: ReactNode) {}
}

type Left = "onSelectItem" | "isItemSelectable" | "prefetchItem" | "measurement" | "estimatedRowHeight"
type PageListProps<T> = Omit<VirtualListProps<T>, Left> & {
  readonly estimatedRowHeight: number
  /** What is read or pressed after the rows. `footer` is for space alone. */
  readonly end?: ReactNode
}

/**
 * A long list on a page: `UI.VirtualList`, with what One 3.11.1 needs on Android. A list under a sheet takes the swipes
 * meant for the sheet, so it is still while one is open: not for a list inside a sheet. And TalkBack reads a footer
 * before the rows, so `end` is the last row there.
 */
export function PageList<T>({ style, items, itemKey, renderItem, end, footer, ...list }: PageListProps<T>) {
  const covered = useCovered()
  const keyOf = useCallback((x: T | End, i: number) => (x instanceof End ? "end" : itemKey(x, i)), [itemKey])
  const draw = useCallback((x: T | End, i: number) => (x instanceof End ? x.node : renderItem(x, i)), [renderItem])
  // With no rows the list says `empty`, and the end stands under it as the footer.
  const row = ANDROID && end != null && items.length > 0
  // `UI.Scroll`'s own prop: the list hands it on, but its types leave it out.
  const still: object = ANDROID ? { enabled: !covered } : {}
  return (
    <UI.VirtualList<T | End>
      {...list}
      {...still}
      items={row ? [...items, new End(end)] : items}
      itemKey={keyOf}
      renderItem={draw}
      footer={row ? footer : (end ?? footer)}
      style={{ flex: 1, ...style }}
    />
  )
}
