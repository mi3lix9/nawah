import { Portal } from "one/ui"
import { type ReactNode, useState } from "react"
import { LayerBox } from "./LayerBox.tsx"

const IOS = process.env.ONE_PLATFORM === "ios"
let opened = 0

/** The one place overlays draw: above the whole app (./OverlayHost.tsx), out of any list's clip or stacking; a later one
 *  over an earlier one. On iOS one that draws itself again goes over those that opened from it (a Story over its menu, One
 *  3.11.1), so there each has its height. */
export const Layer = ({ children }: { children: ReactNode }) => {
  const [at] = useState(() => ++opened)
  return (
    <Portal hostName="overlay" {...(IOS ? { style: { zIndex: at } } : {})}>
      <LayerBox>{children}</LayerBox>
    </Portal>
  )
}
