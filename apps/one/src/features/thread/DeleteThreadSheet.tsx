// The Delete thread sheet's body, for SheetHost (it frames it; it reads ui.sheet).
import { useUi } from "../../app/ui.ts"
import { DeleteThreadConfirm } from "./threads.tsx"

export const DeleteThreadSheet = () => {
  const s = useUi((u) => u.sheet)
  return s?._tag === "DeleteThread" ? <DeleteThreadConfirm rootId={s.rootId} /> : null
}
