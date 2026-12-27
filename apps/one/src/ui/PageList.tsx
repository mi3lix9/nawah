import type { VirtualListProps } from "one"
import * as UI from "one/ui"
import { type ReactNode, useCallback } from "react"
import { useCovered } from "./behind" // no extension: the platform file wins

const ANDROID = process.env.ONE_PLATFORM === "android"

class Foot {
  constructor(readonly node: ReactNode) {}
}

type Left = "onSelectItem" | "isItemSelectable" | "prefetchItem" | "measurement" | "estimatedRowHeight"
type PageListProps<T> = Omit<VirtualListProps<T>, Left> & { readonly estimatedRowHeight: number }

/**
 * A long list on a page: `UI.VirtualList`, with what One 3.11.1 needs on Android. A list under a sheet takes the swipes
 * meant for the sheet, so it is still while one is open. And TalkBack reads a footer before the rows, so it is the last
 * row there.
 */
export function PageList<T>({ style, items, itemKey, renderItem, footer, ...list }: PageListProps<T>) {
  const covered = useCovered()
  const keyOf = useCallback((x: T | Foot, i: number) => (x instanceof Foot ? "footer" : itemKey(x, i)), [itemKey])
  const draw = useCallback((x: T | Foot, i: number) => (x instanceof Foot ? x.node : renderItem(x, i)), [renderItem])
  const last = ANDROID && footer != null
  // `UI.Scroll`'s own prop: the list hands it on, but its types leave it out.
  const still: object = ANDROID ? { enabled: !covered } : {}
  return (
    <UI.VirtualList<T | Foot>
      {...list}
      {...still}
      items={last ? [...items, new Foot(footer)] : items}
      itemKey={keyOf}
      renderItem={draw}
      footer={last ? null : footer}
      style={{ flex: 1, ...style }}
    />
  )
}
