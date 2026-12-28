import type { JSX } from "one/jsx"
import { cn } from "./cn.ts"

export function Card({ className, ...props }: JSX.IntrinsicElements["section"]) {
  return (
    <section
      className={cn("flex flex-col gap-4 rounded-control border border-rule bg-bg p-5 text-ink shadow-xs", className)}
      {...props}
    />
  )
}
