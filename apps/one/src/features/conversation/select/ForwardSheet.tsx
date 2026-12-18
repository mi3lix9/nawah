// The Forward and Delete messages sheets' bodies, for SheetHost (it frames them; they read ui.sheet).
import { useUi } from "../../../app/ui.ts"
import { DeleteMessagesConfirm, ForwardPicker } from "../select.tsx"

export const ForwardSheet = () => {
  const s = useUi((u) => u.sheet)
  return s?._tag === "Forward" ? <ForwardPicker ids={s.ids} /> : null
}

export const DeleteMessagesSheet = () => {
  const s = useUi((u) => u.sheet)
  return s?._tag === "DeleteMessages" ? <DeleteMessagesConfirm ids={s.ids} /> : null
}
