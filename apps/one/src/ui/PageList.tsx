import type { VirtualListHandle, VirtualListProps } from "one"
import * as UI from "one/ui"
import { type ReactNode, useCallback, useImperativeHandle, useRef, useState } from "react"
import { useCovered } from "./behind" // no extension: the platform file wins
import { makeHand } from "./hand.ts"

const ANDROID = process.env.ONE_PLATFORM === "android"

/** Screens of rows Android keeps drawn above and below what is seen, at most. Each is laid out again when the window folds
 *  or turns, and moved in every frame of a scroll: with six, unfolding stood still for 600 ms. One leaves no gap in a fast
 *  fling; in the very fastest there are some with six as well. */
const SCREENS = 1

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
export function PageList<T>(props: PageListProps<T>) {
  return ANDROID && props.onScroll ? <ByHand {...props} /> : <Rows {...props} />
}

/** Android: `userInitiated` of `onScroll` says whether a hand moves it, as it does elsewhere. */
function ByHand<T>({ ref, onScroll, ...list }: PageListProps<T>) {
  const [hand] = useState(() => makeHand())
  const inner = useRef<VirtualListHandle>(null)
  useImperativeHandle(
    ref,
    (): VirtualListHandle => ({
      scrollTo: (o) => (hand.release(), inner.current?.scrollTo(o)),
      scrollToEnd: (o) => (hand.release(), inner.current?.scrollToEnd(o)),
      scrollToIndex: (o) => (hand.release(), inner.current?.scrollToIndex(o)),
    }),
    [hand],
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col" onPointerCancel={hand.taken}>
      <Rows {...list} ref={inner} onScroll={(e) => onScroll?.({ ...e, userInitiated: hand.moves() })} />
    </div>
  )
}

function Rows<T>({ style, items, itemKey, renderItem, end, footer, overscan, ...list }: PageListProps<T>) {
  const covered = useCovered()
  const keyOf = useCallback((x: T | End, i: number) => (x instanceof End ? "end" : itemKey(x, i)), [itemKey])
  const draw = useCallback((x: T | End, i: number) => (x instanceof End ? x.node : renderItem(x, i)), [renderItem])
  // With no rows the list says `empty`, and the end stands under it as the footer.
  const row = ANDROID && end != null && items.length > 0
  // `UI.Scroll`'s own prop: the list hands it on, but its types leave it out.
  const still: object = ANDROID ? { enabled: !covered } : {}
  const near = ANDROID ? Math.min(overscan ?? SCREENS, SCREENS) : overscan
  return (
    <UI.VirtualList<T | End>
      {...list}
      {...still}
      {...(near === undefined ? {} : { overscan: near })}
      items={row ? [...items, new End(end)] : items}
      itemKey={keyOf}
      renderItem={draw}
      footer={row ? footer : (end ?? footer)}
      style={{ flex: 1, ...style }}
    />
  )
}
