import { Portal } from "one/ui"
import type { ReactNode } from "react"

/** Draws `children` above the whole app (the root `overlay` host), out of any list's clip or stacking. */
export const Layer = ({ children }: { children: ReactNode }) => (
  <Portal hostName="overlay">
    {/* The web host lets taps through where it is empty; its layers take them. */}
    <div className="pointer-events-auto contents">{children}</div>
  </Portal>
)
