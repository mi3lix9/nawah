import type { JSX } from "one/jsx"
import { cn } from "./cn.ts"
import { Icon, type IconName } from "./Icon.tsx"

export function IconButton({
  label,
  icon,
  size = 20,
  className,
  type = "button",
  ...props
}: Omit<JSX.IntrinsicElements["button"], "children"> & { label: string; icon: IconName; size?: number }) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn(
        "inline-flex h-9 w-9 items-center justify-center rounded-md text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)]",
        className,
      )}
      {...props}
    >
      <Icon name={icon} size={size} />
    </button>
  )
}
