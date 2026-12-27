import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { Icon, type IconName } from "./Icon.tsx"

/** One line over a list that says what is different now: "You're offline. …" */
export const Note = ({
  icon = "offline",
  children,
  className,
}: {
  icon?: IconName
  children: ReactNode
  className?: string
}) => (
  <div
    role="status"
    className={cn("flex items-center gap-2 rounded-control bg-field px-3 py-2 text-meta text-ink-2", className)}
  >
    <Icon name={icon} size={18} />
    <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
  </div>
)
