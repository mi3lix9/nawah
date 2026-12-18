// Android: the kit's sheets drawn as HTML in the root overlay, not one/ui's native sheet. The native sheet lays out
// nothing in a right-to-left locale (One 3.11.1: an Arabic phone saw an empty sheet), and the drawn one inherits the
// theme and direction like any screen.
import { addAndroidBackHandler } from "one/android/back"
import { Portal } from "one/ui"
import { type ReactNode, useEffect } from "react"
import { cn } from "./cn.ts"

/** A card docked to the bottom (or the whole screen with `full`) over a dimmed screen. Tap outside or Back closes it. */
export function Docked({
  label,
  open,
  onClose,
  full,
  className,
  children,
}: {
  label: string
  open: boolean
  onClose: () => void
  full?: boolean
  className?: string
  children: ReactNode
}) {
  useEffect(() => (open ? addAndroidBackHandler(onClose) : undefined), [open, onClose])
  if (!open) return null
  return (
    <Portal hostName="overlay">
      <div aria-hidden="true" className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={cn(
          "absolute inset-x-0 bottom-0 flex max-h-[92%] flex-col overflow-y-auto rounded-t-2xl border border-b-0 border-[var(--rule)] bg-[var(--bg)] pb-[env(safe-area-inset-bottom)] text-[var(--ink)] shadow-[var(--shadow)]",
          full && "top-0 max-h-none rounded-none border-0 pt-[env(safe-area-inset-top)]",
          className,
        )}
      >
        {children}
      </div>
    </Portal>
  )
}
