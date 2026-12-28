import type { ReactNode } from "react"

/** A whole screen in a layer. `fixed` leaves its layer on iOS, and lies over what opens from it (One 3.11.1). */
export const SCREEN = process.env.ONE_PLATFORM === "ios" ? "absolute inset-0" : "fixed inset-0"

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()

/** What happens in an overlay stays in it: React would send a click on to the row that opened it. */
export const LayerBox = ({ children }: { children: ReactNode }) => (
  // The host lets taps through where it is empty; its layers take them.
  <div
    className="pointer-events-auto contents"
    onClick={stop}
    onContextMenu={stop}
    onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()}
  >
    {children}
  </div>
)
