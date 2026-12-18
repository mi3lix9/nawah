import type { PartElementProps } from "one/jsx"
import { cloneElement, useState, type ReactElement, type ReactNode } from "react"
import { BottomSheet } from "./BottomSheet.tsx"

/** Native: one/ui's Popover does not present on Android (3.11.1), so the content opens in a bottom sheet. */
export function Popover({
  label,
  trigger,
  open,
  onOpenChange,
  className,
  children,
}: {
  label: string
  trigger: ReactElement<PartElementProps>
  open?: boolean
  onOpenChange?: (open: boolean) => void
  side?: "top" | "bottom" | "inline-start" | "inline-end"
  align?: "start" | "center" | "end"
  className?: string
  children: ReactNode
}) {
  const [own, setOwn] = useState(false)
  const set = (next: boolean) => {
    setOwn(next)
    onOpenChange?.(next)
  }
  return (
    <>
      {cloneElement(trigger, { onClick: () => set(true) })}
      {/* Full width: `className` sizes the web's anchored popup, not a sheet. */}
      <BottomSheet
        label={label}
        open={open ?? own}
        onOpenChange={set}
        {...(className ? { className: className.replace(/(^|\s)(\S+:)?w-\S+/g, "") } : {})}
      >
        {children}
      </BottomSheet>
    </>
  )
}
