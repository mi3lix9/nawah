import type { JSX } from "one/jsx"
import { cn } from "./cn.ts"
import { Icon, type IconName } from "./Icon.tsx"
import { press } from "./press.ts"

/** An icon alone still has a name: `label` is what a screen reader says and a pointer shows. */
export function IconButton({
  label,
  icon,
  size = 22,
  className,
  type = "button",
  ...props
}: Omit<JSX.IntrinsicElements["button"], "children"> & { label: string; icon: IconName; size?: number }) {
  return (
    <button
      type={type}
      aria-label={label}
      {...(process.env.ONE_PLATFORM === "web" ? { title: label } : {})}
      className={cn(
        "inline-flex h-hit w-hit shrink-0 items-center justify-center rounded-pill text-(--ink-2) hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)] disabled:opacity-50",
        press,
        className,
      )}
      {...props}
    >
      <Icon name={icon} size={size} />
    </button>
  )
}
