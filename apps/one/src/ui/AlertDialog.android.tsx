// Android: the web's confirm card (./AlertDialog.tsx) drawn in the app's overlay, not Material's text-button alert.
import { buttonBase, buttonClass } from "./Button.tsx"
import { cn } from "./cn.ts"
import { Centered } from "./Floating.android.tsx"

export function AlertDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  danger,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirmLabel: string
  cancelLabel: string
  danger?: boolean
  onConfirm: () => void
}) {
  if (!open) return null
  const close = () => onOpenChange(false)
  return (
    <Centered onClose={close}>
      <div
        role="alertdialog"
        aria-label={title}
        className="flex flex-col gap-4 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-6 text-[var(--ink)] shadow-[var(--shadow)]"
      >
        <div className="flex flex-col gap-2">
          <h2 className="m-0 text-lg font-semibold">{title}</h2>
          {description ? <p className="m-0 text-sm text-[var(--muted)]">{description}</p> : null}
        </div>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className={cn(buttonBase, "h-11", buttonClass(danger ? "danger" : "primary"))}
            onClick={() => {
              close()
              onConfirm()
            }}
          >
            {confirmLabel}
          </button>
          <button type="button" className={cn(buttonBase, "h-11", buttonClass("ghost"))} onClick={close}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </Centered>
  )
}
