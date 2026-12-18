import type { JSX } from "one/jsx"
import { cn } from "./cn.ts"
import { inputClass } from "./Input.tsx"

export function Textarea({ className, ...props }: JSX.IntrinsicElements["textarea"]) {
  return <textarea className={cn(inputClass, "h-auto min-h-16 py-2", className)} {...props} />
}
