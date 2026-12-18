import type { PartElementProps } from "one/jsx"
import { Popover as OnePopover } from "one/ui"
import type { ReactElement, ReactNode } from "react"
import { cn } from "./cn.ts"

/** shadcn's Popover: `trigger` opens a card anchored to it. */
export function Popover({
  label,
  trigger,
  open,
  onOpenChange,
  side = "bottom",
  align = "center",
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
  return (
    <OnePopover.Root
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange ? { onOpenChange: (o: boolean) => onOpenChange(o) } : {})}
    >
      <OnePopover.Trigger render={trigger} />
      <OnePopover.Popup
        aria-label={label}
        side={side}
        align={align}
        sideOffset={4}
        className={cn(
          "z-50 w-72 rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-4 text-sm text-[var(--ink)] shadow-[var(--shadow)] outline-none",
          className,
        )}
      >
        {children}
      </OnePopover.Popup>
    </OnePopover.Root>
  )
}
