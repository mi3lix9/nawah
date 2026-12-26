// One's web Portal attaches every overlay again whenever one opens or closes, and a node that moves loses the focus: a
// sheet opened from a menu went deaf as the menu left. React's own leaves the others alone.
import type { ReactNode } from "react"
import { createPortal } from "react-dom"
import { LayerBox } from "./LayerBox.tsx"
import { useOverlayHost } from "./OverlayHost.web.tsx"

export const Layer = ({ children }: { children: ReactNode }) => {
  const host = useOverlayHost()
  return host && createPortal(<LayerBox>{children}</LayerBox>, host)
}
