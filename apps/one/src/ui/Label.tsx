import type { JSX } from "one/jsx"
import { cn } from "./cn.ts"

export function Label({ className, ...props }: JSX.IntrinsicElements["label"]) {
  return (
    <label
      className={cn("flex items-center gap-2 text-sub leading-none font-medium select-none", className)}
      {...props}
    />
  )
}
