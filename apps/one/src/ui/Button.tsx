import type { JSX } from "one/jsx"
import { cn } from "./cn.ts"

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "warn"

const variants: Record<ButtonVariant, string> = {
  // One primary everywhere: the theme accent. Disabled is the same at half opacity (the base class), never a grey.
  primary: "bg-[var(--accent)] text-[var(--accent-ink)] shadow-xs hover:opacity-90",
  secondary: "border border-[var(--rule)] bg-[var(--bg)] text-[var(--ink)] shadow-xs hover:bg-[var(--hover)]",
  ghost: "text-[var(--ink-2)] hover:bg-[var(--hover)]",
  danger: "border border-[var(--rule)] text-[var(--danger)] shadow-xs hover:bg-[var(--danger-soft)]",
  warn: "bg-[var(--warn)] text-[var(--warn-ink)] hover:opacity-90",
}

/** A variant's color classes. */
export const buttonClass = (variant: ButtonVariant) => variants[variant]

export const buttonBase =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-4 text-sm font-medium whitespace-nowrap transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"

export function Button({
  variant = "secondary",
  className,
  type = "button",
  ...props
}: JSX.IntrinsicElements["button"] & { variant?: ButtonVariant }) {
  return <button type={type} className={cn(buttonBase, variants[variant], className)} {...props} />
}
