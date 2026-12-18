import { Dialog } from "one/ui"
import { useWindowSize } from "one"
import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { OverlayScope } from "./OverlayHost"
import { useThemeScope } from "./theme.ts"

/**
 * The app's modal (primitives' `Sheet`): a centered card on wide screens; on phones a bottom sheet, or the full
 * screen with `full`. Native presents it as the platform's own sheet/dialog.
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
  const wide = useWindowSize().width >= 768
  const theme = useThemeScope()
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      // Android: a full-height sheet, not a cover; a cover's content takes no taps there (One 3.11.1).
      presentation={wide ? "card" : full && process.env.ONE_PLATFORM !== "android" ? "cover" : "sheet"}
      {...(full && !wide && process.env.ONE_PLATFORM === "android" ? { snapPoints: [1] } : {})}
    >
      <Dialog.Viewport>
        <Dialog.Backdrop className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" />
        <Dialog.Popup
          aria-label={label}
          className={cn(
            "w-[min(560px,calc(100vw-24px))] max-h-[85vh] overflow-auto rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-0 text-[var(--ink)] shadow-[var(--shadow)] max-md:w-full max-md:rounded-b-none",
            full &&
              "max-md:h-dvh max-md:max-h-none max-md:max-w-none max-md:rounded-none max-md:border-0 max-md:shadow-none",
            className,
          )}
        >
          <div {...theme.attrs} style={theme.style} className="flex min-h-0 flex-col text-[var(--ink)]">
            <OverlayScope>{children}</OverlayScope>
          </div>
        </Dialog.Popup>
      </Dialog.Viewport>
    </Dialog.Root>
  )
}
