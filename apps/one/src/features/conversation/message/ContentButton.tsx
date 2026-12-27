import type { ReactNode } from "react"
import { cn, press } from "../../../ui/index.ts"

/** A button inside a bubble, whatever the bubble's color: a tint of its own ink under the words. */
export const ContentButton = ({
  label,
  disabled,
  className,
  onClick,
  children,
}: {
  label?: string
  disabled?: boolean
  className?: string
  onClick: () => void
  children: ReactNode
}) => (
  <button
    type="button"
    aria-label={label}
    disabled={disabled === true}
    className={cn(
      "relative flex min-h-hit flex-1 items-center justify-center gap-2 overflow-hidden rounded-pill px-3 text-center text-sub font-semibold disabled:opacity-45",
      press,
      className,
    )}
    onClick={onClick}
  >
    <span aria-hidden="true" className="absolute inset-0 bg-current opacity-10" />
    {children}
  </button>
)
