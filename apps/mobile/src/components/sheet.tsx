import { BottomSheet, Host, RNHostView } from "@expo/ui"
import type { ReactElement } from "react"
import { useColors } from "../theme.ts"

/** A native bottom sheet (`@expo/ui`) holding React Native content. */
export const Sheet = ({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactElement }) => {
  const c = useColors()
  return (
    <Host matchContents>
      <BottomSheet isPresented={open} onDismiss={onClose} containerColor={c.bg} contentColor={c.ink}>
        <RNHostView matchContents>{children}</RNHostView>
      </BottomSheet>
    </Host>
  )
}
