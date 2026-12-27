import type { JSX } from "one/jsx"
import { cn } from "./cn.ts"
import { haptic } from "../motion/haptic.ts"
import { press } from "./press.ts"

/** `main` one per screen, `plain`, `danger` (solid: it does what can't be undone). The rest are older names. */
export type ButtonVariant = "main" | "plain" | "danger" | "primary" | "secondary" | "ghost" | "warn"

const main = "bg-accent text-accent-ink"
const plain = "bg-[color-mix(in_srgb,var(--ink)_8%,transparent)] text-ink"
const variants: Record<ButtonVariant, string> = {
  main,
  plain,
  danger: "bg-danger-fill text-danger-fill-ink",
  primary: main,
  secondary: plain,
  ghost: "text-ink hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]",
  warn: "bg-warn text-warn-ink",
}

/** A variant's color classes. */
export const buttonClass = (variant: ButtonVariant) => variants[variant]

export const buttonBase = cn(
  "inline-flex min-h-hit items-center justify-center gap-2 rounded-pill px-5 text-center text-sub font-semibold disabled:cursor-default disabled:opacity-50",
  press,
)

/** `busy`: its work is under way; it keeps its size and takes no second press. */
export function Button({
  variant = "plain",
  wide,
  busy,
  disabled,
  className,
  type = "button",
  onClick,
  ...props
}: JSX.IntrinsicElements["button"] & { variant?: ButtonVariant; wide?: boolean; busy?: boolean }) {
  return (
    <button
      type={type}
      disabled={disabled === true || busy === true}
      {...(busy ? { "aria-busy": true } : {})}
      className={cn(buttonBase, variants[variant], wide && "min-h-12.5 w-full", className)}
      {...props}
      onClick={(e) => {
        onClick?.(e)
        if (variant === "main" || variant === "primary") haptic("select")
      }}
    />
  )
}
