import { Sheet as OneSheet } from "one/ui"
import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { OverlayScope } from "./OverlayHost"
import { useThemeScope } from "./theme.ts"

/** Always a bottom sheet (drag to dismiss), on every width. `snapPoints` are viewport fractions or pixels. */
export function BottomSheet({
  label,
  open,
  onOpenChange,
  snapPoints,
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
  const theme = useThemeScope()
  return (
    <OneSheet.Root open={open} onOpenChange={(next) => onOpenChange(next)} {...(snapPoints ? { snapPoints } : {})}>
      <OneSheet.Viewport>
        <OneSheet.Backdrop className="fixed inset-0 bg-black/50" />
        <OneSheet.Popup
          aria-label={label}
          className={cn(
            "w-full rounded-t-xl border border-b-0 border-[var(--rule)] bg-[var(--bg)] p-4 pb-[calc(16px+env(safe-area-inset-bottom))] text-[var(--ink)] shadow-[var(--shadow)]",
            className,
          )}
        >
          <div {...theme.attrs} style={theme.style} className="flex min-h-0 flex-col text-[var(--ink)]">
            <OverlayScope>{children}</OverlayScope>
          </div>
        </OneSheet.Popup>
      </OneSheet.Viewport>
    </OneSheet.Root>
  )
}
