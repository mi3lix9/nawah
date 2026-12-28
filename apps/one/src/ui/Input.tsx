import type { JSX } from "one/jsx"
import { cn } from "./cn.ts"

/** shadcn's Input in the theme's colors. */
export const inputClass =
  "h-9 w-full min-w-0 rounded-tight border border-rule bg-transparent px-3 text-sub text-ink shadow-xs outline-none placeholder:text-muted focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)] disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger"

export function Input({ className, ...props }: JSX.IntrinsicElements["input"]) {
  return <input className={cn(inputClass, className)} {...props} />
}
