import type { ReactNode } from "react"
import { cn } from "../../ui/index.ts"

/** One row of a card that is too long to draw at once: the first and the last round its corners. */
export const ListCard = ({ first, last, children }: { first: boolean; last: boolean; children: ReactNode }) => (
  <div className="mx-auto w-full max-w-column px-3">
    <div
      className={cn(
        "overflow-hidden bg-bubble",
        first ? "rounded-t-card" : "border-t border-glass-border",
        last && "rounded-b-card",
      )}
    >
      {children}
    </div>
  </div>
)

export const ListHead = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto w-full max-w-column px-3">
    <h2 dir="auto" className="m-0 px-3 pt-4 pb-2 text-meta font-semibold text-muted">
      {children}
    </h2>
  </div>
)
