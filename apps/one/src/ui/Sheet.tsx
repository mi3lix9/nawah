import { Dialog } from "one/ui"
import type { ReactNode } from "react"
import { cn } from "./cn.ts"

/**
 * Web Sheet, drawn like the old web's `<dialog>`: a centered card over a dimmed, blurred backdrop; on phones a card
 * docked to the bottom with side margins that fits its content, or the full screen with `full`.
 */
export function Sheet({
  label,
  open,
  onCancel,
  full,
  className,
  children,
}: {
  label: string
  open: boolean
  onCancel: () => void
  full?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onCancel()} presentation="card">
      {/* The dialog sits in the top layer, so only its ::backdrop can blur the page behind it. */}
      <Dialog.Viewport className="backdrop:backdrop-blur-[2px]">
        <Dialog.Backdrop className="fixed inset-0 bg-black/50" />
        <Dialog.Popup
          aria-label={label}
          className={cn(
            "relative w-[min(560px,calc(100vw-24px))] max-h-[85vh] overflow-auto rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-0 text-[var(--ink)] shadow-[var(--shadow)] max-md:w-[calc(100vw-38px)] max-md:self-end max-md:rounded-b-none",
            full &&
              "max-md:h-dvh max-md:max-h-none max-md:w-full max-md:max-w-none max-md:rounded-none max-md:border-0 max-md:shadow-none",
            className,
          )}
        >
          {children}
        </Dialog.Popup>
      </Dialog.Viewport>
    </Dialog.Root>
  )
}
