import type { ReactNode } from "react"
import { cn } from "../../../ui/index.ts"

export const HScroll = ({ children, className, label }: { children: ReactNode; className?: string; label: string }) => (
  <nav aria-label={label} className={cn("overflow-x-auto [scrollbar-width:none]", className)}>
    {children}
  </nav>
)
