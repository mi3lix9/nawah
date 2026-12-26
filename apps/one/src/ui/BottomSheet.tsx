import type { ReactNode } from "react"
import { Surface } from "./Surface.tsx"

/** The older props of `Sheet`. It fits its content, so `snapPoints` do nothing. */
export const BottomSheet = ({
  open,
  onOpenChange,
  snapPoints: _,
  className,
  children,
  label,
}: {
  label: string
  open: boolean
  onOpenChange: (open: boolean) => void
  snapPoints?: readonly number[]
  className?: string
  children: ReactNode
}) => (
  <Surface label={label} open={open} onClose={() => onOpenChange(false)}>
    <div className={className ?? "p-4"}>{children}</div>
  </Surface>
)
