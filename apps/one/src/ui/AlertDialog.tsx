import { AlertDialog as OneAlert } from "one/ui"
import { buttonBase, buttonClass } from "./Button.tsx"
import { cn } from "./cn.ts"

/** A confirm dialog like the web's delete dialogs: a title, a line, Cancel and a confirm button (red outline when `danger`). */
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
  return (
    <OneAlert.Root open={open} onOpenChange={(next) => onOpenChange(next)} initialFocus="popup">
      <OneAlert.Viewport>
        <OneAlert.Backdrop className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" />
        <OneAlert.Popup className="flex w-[min(440px,calc(100vw-24px))] flex-col gap-4 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-6 text-[var(--ink)] shadow-[var(--shadow)]">
          <div className="flex flex-col gap-2">
            <OneAlert.Title className="m-0 text-lg font-semibold">{title}</OneAlert.Title>
            {description ? (
              <OneAlert.Description className="m-0 text-sm text-[var(--muted)]">{description}</OneAlert.Description>
            ) : null}
          </div>
          {/* Confirm first: Android's Material alert lays the buttons out right to left. */}
          <div className="flex flex-col gap-2 sm:flex-row-reverse sm:justify-start">
            <OneAlert.Close
              className={cn(buttonBase, buttonClass(danger ? "danger" : "primary"))}
              onClick={onConfirm}
            >
              {confirmLabel}
            </OneAlert.Close>
            <OneAlert.Close className={cn(buttonBase, buttonClass("ghost"))}>{cancelLabel}</OneAlert.Close>
          </div>
        </OneAlert.Popup>
      </OneAlert.Viewport>
    </OneAlert.Root>
  )
}
