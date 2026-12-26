import { Portal } from "one/ui"
import type { ReactNode } from "react"
import { LayerBox } from "./LayerBox.tsx"

/** The one place overlays draw: above the whole app (./OverlayHost.tsx), out of any list's clip or stacking; a later one
 *  over an earlier one. */
export const Layer = ({ children }: { children: ReactNode }) => (
  <Portal hostName="overlay">
    <LayerBox>{children}</LayerBox>
  </Portal>
)
