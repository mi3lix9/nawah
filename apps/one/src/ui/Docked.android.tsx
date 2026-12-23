// Android: the kit's sheets drawn as HTML in the root overlay, not one/ui's native sheet. The native sheet lays out
// nothing in a right-to-left locale (One 3.11.1: an Arabic phone saw an empty sheet), and the drawn one inherits the
// theme and direction like any screen.
import { addAndroidBackHandler } from "one/android/back"
import { One, useWindowSize } from "one"
import { Portal } from "one/ui"
import { type ReactNode, useEffect, useRef } from "react"
import { cn } from "./cn.ts"

/** The window shrinks as the keyboard opens and One leaves the scrolling to the app: brings the field being typed in
 *  back into view. */
const useFieldInView = (open: boolean) => {
  const field = useRef<{ scrollIntoView?: (o: { block: "center" }) => unknown } | null>(null)
  useEffect(() => {
    if (!open) return undefined
    return One.Keyboard.onEvent("keyboardDidShow", () => {
      void field.current?.scrollIntoView?.({ block: "center" })
    })
  }, [open])
  return field
}

/** A card docked to the bottom (or the whole screen with `full`) over a dimmed screen, centered when the window is wide
 *  (a tablet, a phone on its side). Tap outside or Back closes it. */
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
  const field = useFieldInView(open)
  const wide = useWindowSize().width >= 768
  if (!open) return null
  return (
    <Portal hostName="overlay">
      <div aria-hidden="true" className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        className={cn(
          "pointer-events-none absolute inset-0 flex flex-col justify-end",
          wide && "items-center",
          wide && full && "justify-center",
        )}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={label}
          onFocus={(e) => {
            field.current = e.target as never
          }}
          className={cn(
            "pointer-events-auto flex max-h-[92%] w-full flex-col overflow-y-auto rounded-t-2xl border border-b-0 border-[var(--rule)] bg-[var(--bg)] pb-[env(safe-area-inset-bottom)] text-[var(--ink)] shadow-[var(--shadow)]",
            full && "h-full max-h-none rounded-none border-0 pt-[env(safe-area-inset-top)]",
            className,
          )}
        >
          {children}
        </div>
      </div>
    </Portal>
  )
}
