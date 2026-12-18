import { dotLabel, type Dot } from "@nawah/ui/names"
import { cn } from "./cn.ts"

export const dotColor: Record<Dot, string> = {
  online: "var(--ok)",
  away: "var(--away)",
  dnd: "var(--dnd)",
  offline: "var(--offline)",
  idle: "var(--ok)",
  working: "var(--accent)",
  "needs-you": "var(--warn)",
  off: "var(--offline)",
}

export function StatusDot({ dot, size = 10 }: { dot: Dot; size?: number }) {
  return (
    <span
      role="img"
      aria-label={dotLabel(dot)}
      className={cn("inline-block rounded-full ring-2 ring-[var(--bg)]", dot === "working" && "animate-pulse")}
      style={{ width: size, height: size, background: dotColor[dot] }}
    />
  )
}
