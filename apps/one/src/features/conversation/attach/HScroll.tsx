// The attach tabs' sideways scroll on Android/iOS: a div with overflow-x clips its far end at the unscrolled width.
import * as UI from "one/ui"
import type { ReactNode } from "react"

export const HScroll = ({ children, className, label }: { children: ReactNode; className?: string; label: string }) => (
  <nav aria-label={label} className={className}>
    <UI.Scroll axis="x" style={{ flex: 1 }}>
      <div className="flex">{children}</div>
    </UI.Scroll>
  </nav>
)
