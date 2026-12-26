import type { ReactNode } from "react"
import { IconButton } from "./IconButton.tsx"
import { Surface } from "./Surface.tsx"
import { word } from "./words.ts"

/**
 * One sheet everywhere: a bottom sheet with one pane (drag it down to close; it stands on the keyboard); with two a
 * popover beside `anchor`, or without one a card in the middle. With `title` it draws its own top row; `foot` holds its
 * main button and stays in view. Escape, Back and a press outside call `onCancel`.
 */
export function Sheet({
  label,
  open,
  onCancel,
  title,
  onBack,
  foot,
  anchor,
  side,
  align,
  full,
  sizeKey,
  className,
  children,
}: {
  label: string
  open: boolean
  onCancel: () => void
  title?: ReactNode
  /** A step before this one: Back in the top row. */
  onBack?: () => void
  foot?: ReactNode
  /** The element that opened it, or a press on screen. */
  anchor?: unknown
  side?: "top" | "bottom"
  align?: "start" | "center" | "end"
  /** With one pane, the whole screen. */
  full?: boolean
  /** Names the step it shows: another one can have another size. */
  sizeKey?: string
  className?: string
  children?: ReactNode
}) {
  return (
    <Surface
      label={label}
      open={open}
      onClose={onCancel}
      {...(anchor == null ? {} : { anchor })}
      {...(side ? { side } : {})}
      {...(align ? { align } : {})}
      {...(full ? { full } : {})}
      {...(sizeKey ? { sizeKey } : {})}
      {...(className ? { className } : {})}
      head={
        title == null ? null : (
          <div className="flex shrink-0 items-center gap-1 p-2">
            {onBack ? <IconButton label={word("back")} icon="back" onClick={onBack} /> : null}
            <h2 className="m-0 min-w-0 flex-1 ps-2 text-title leading-tight font-bold wrap-anywhere">{title}</h2>
            <IconButton label={word("close")} icon="close" onClick={onCancel} />
          </div>
        )
      }
      foot={foot == null ? null : <div className="flex flex-col gap-2 p-3">{foot}</div>}
    >
      {children}
    </Surface>
  )
}
