import type { ReactNode } from "react"
import { Docked } from "./Docked.android.tsx"

/** Android: the app's modal as a drawn bottom sheet (see Docked); `full` fills the screen. */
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
    <Docked
      label={label}
      open={open}
      onClose={onCancel}
      {...(full ? { full } : {})}
      {...(className ? { className } : {})}
    >
      {children}
    </Docked>
  )
}
