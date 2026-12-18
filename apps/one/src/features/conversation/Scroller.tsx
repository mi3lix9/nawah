// The message list's scroll area on Android/iOS: one/ui's VirtualList, starting at the end and following it.
import * as UI from "one/ui"
import type { ReactNode } from "react"
import { cn } from "../../ui/index.ts"
import type { Row } from "./MessageList.tsx"

export const Scroller = (o: {
  rows: ReadonlyArray<Row>
  glass: boolean
  label: string
  head?: ReactNode
  empty?: ReactNode
  className?: string
  listClassName?: string
  onTop?: () => void
  /** Web only (Scroller.web.tsx). */
  keepScrollOn?: unknown
}) => (
  <div aria-label={o.label} className={cn("flex min-h-0 flex-1 flex-col", o.className)}>
    <UI.VirtualList
      items={o.rows}
      itemKey={(r) => r.key}
      renderItem={(r) => r.node}
      estimatedRowHeight={72}
      overscan={6}
      followEnd
      header={<div className={o.listClassName}>{o.head}</div>}
      empty={o.empty}
      keyboardDismissMode="interactive"
      style={{ flex: 1 }}
      {...(o.onTop ? { onStartReached: o.onTop } : {})}
    />
  </div>
)
