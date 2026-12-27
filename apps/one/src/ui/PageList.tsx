import type { VirtualListProps } from "one"
import * as UI from "one/ui"
import { useCovered } from "./behind" // no extension: the platform file wins

/**
 * A long list on a page: `UI.VirtualList`, still while a sheet, menu or dialog is open. Android gives a swipe to a list
 * under the finger also when a sheet covers it, and the sheet would not scroll (One 3.11.1; `pointer-events` that
 * changes while it is drawn does nothing).
 */
export function PageList<T>({ style, ...list }: VirtualListProps<T>) {
  const covered = useCovered()
  // `UI.Scroll`'s own prop: the list hands it on, but its types leave it out.
  const still: object = process.env.ONE_PLATFORM === "android" ? { enabled: !covered } : {}
  return <UI.VirtualList {...list} {...still} style={{ flex: 1, ...style }} />
}
