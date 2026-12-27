import type { JSX } from "one/jsx"
import { cn } from "./cn.ts"

export function Card({ className, ...props }: JSX.IntrinsicElements["section"]) {
  return (
    <section
      className={cn(
        "flex flex-col gap-4 rounded-control border border-[var(--rule)] bg-[var(--bg)] p-5 text-[var(--ink)] shadow-xs",
        className,
      )}
      {...props}
    />
  )
}
