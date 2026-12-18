import { FILLED, MIRRORED, paths, type IconName } from "@nawah/ui/iconPaths"
import { cn } from "./cn.ts"

export type { IconName }

/** Lucide-style stroke icon (24×24). Decorative: the control carries the name. */
export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={FILLED.has(name) ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", MIRRORED.has(name) && "rtl:-scale-x-100", className)}
    >
      {paths[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}
