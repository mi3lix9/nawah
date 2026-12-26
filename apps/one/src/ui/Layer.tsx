import { Portal } from "one/ui"
import type { ReactNode } from "react"

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()

/**
 * The one place overlays draw: above the whole app (the root's `overlay` host), out of any list's clip or stacking; a
 * later one over an earlier one. What happens in it stays in it: React would send a click on to the row that opened it.
 */
export const Layer = ({ children }: { children: ReactNode }) => (
  <Portal hostName="overlay">
    {/* The host lets taps through where it is empty; its layers take them. */}
    <div
      className="pointer-events-auto contents"
      onClick={stop}
      onContextMenu={stop}
      onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()}
    >
      {children}
    </div>
  </Portal>
)
