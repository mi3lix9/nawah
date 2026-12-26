import { Confirm } from "./Confirm.tsx"

/** The older props of `Confirm`. */
export const AlertDialog = (p: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirmLabel: string
  cancelLabel: string
  danger?: boolean
  onConfirm: () => void
}) => (
  <Confirm
    open={p.open}
    onClose={() => p.onOpenChange(false)}
    title={p.title}
    {...(p.description ? { text: p.description } : {})}
    action={p.confirmLabel}
    cancel={p.cancelLabel}
    danger={p.danger === true}
    onConfirm={p.onConfirm}
  />
)
