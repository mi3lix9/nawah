import { useEffect } from "react"
import { haptic } from "../motion/haptic.ts"
import { Button } from "./Button.tsx"
import { Icon, type IconName } from "./Icon.tsx"
import { Surface } from "./Surface.tsx"
import { toasts } from "./toasts.ts"
import { word } from "./words.ts"

/** Asks once, before what can't be undone: what happens, a solid button that says it, and Cancel under it. */
export function Confirm({
  open,
  onClose,
  title,
  text,
  action,
  cancel,
  danger = true,
  also,
  icon,
  onConfirm,
}: {
  open: boolean
  onClose: () => void
  title: string
  text?: string
  /** The button: the verb itself ("Delete"), never "OK". */
  action: string
  cancel?: string
  danger?: boolean
  /** The same and more: a second button under the first. */
  also?: { readonly label: string; readonly onPick: () => void }
  /** Before the button's word. */
  icon?: IconName
  onConfirm: () => void
}) {
  useEffect(() => {
    if (!open) return
    toasts.clear()
    if (danger) haptic("warning")
    // As it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  return (
    <Surface
      open={open}
      onClose={onClose}
      label={text ? `${title} ${text}` : title}
      role="alertdialog"
      className="md:max-w-100"
    >
      <div className="flex shrink-0 flex-col gap-2 p-4 text-center">
        <h2 className="m-0 text-title leading-tight font-bold wrap-anywhere">{title}</h2>
        {text ? <p className="m-0 text-sub text-pretty wrap-anywhere text-ink-2">{text}</p> : null}
        <Button
          variant={danger ? "danger" : "main"}
          wide
          className="mt-3"
          onClick={() => {
            onClose()
            onConfirm()
          }}
        >
          {icon ? <Icon name={icon} size={20} /> : null}
          {action}
        </Button>
        {also ? (
          <Button
            wide
            onClick={() => {
              onClose()
              also.onPick()
            }}
          >
            {also.label}
          </Button>
        ) : null}
        {/* A stray Enter cancels. */}
        <Button wide data-autofocus="" onClick={onClose}>
          {cancel ?? word("cancel")}
        </Button>
      </div>
    </Surface>
  )
}
