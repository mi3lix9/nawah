import type { ReactNode } from "react"
import { Docked } from "./Docked.android.tsx"

/** Android: always a drawn bottom sheet (see Docked); `snapPoints` don't apply to it. */
export function BottomSheet({
  label,
  open,
  onOpenChange,
  className,
  children,
}: {
  label: string
  open: boolean
  onOpenChange: (open: boolean) => void
  snapPoints?: readonly number[]
  className?: string
  children: ReactNode
}) {
  return (
    <Docked label={label} open={open} onClose={() => onOpenChange(false)} className={className ?? "p-4"}>
      {children}
    </Docked>
  )
}
