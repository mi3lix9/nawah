// Port of apps/web/src/features/group/sheets.ts (SheetView): presents `ui.sheet` (and the New dialog) through the
// src/ui overlays, which open as native sheets on Android/iOS. Each case is a placeholder until its feature lands.
import { Placeholder } from "../../app/Placeholder.tsx"
import { useUi } from "../../app/ui.ts"
import { NewDialog } from "../new/NewDialog.tsx"

export const SheetHost = () => {
  const sheet = useUi((u) => u.sheet)
  const newOpen = useUi((u) => u.newOpen)
  return (
    <>
      {sheet ? <Placeholder name={`Sheet ${sheet._tag}`} props={sheet} /> : null}
      {newOpen ? <NewDialog /> : null}
    </>
  )
}
