import type { JSX } from "one/jsx"
import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { Icon } from "./Icon.tsx"

/**
 * The app's one search field (Telegram's): a pill on the soft surface, the search icon at the start, and an optional
 * `trailing` control inside it at the end (a filter or menu button). `className` sizes the pill (default 36px tall).
 */
export function SearchField({
  label,
  placeholder = label,
  value,
  onChange,
  trailing,
  className,
  ...input
}: Omit<JSX.IntrinsicElements["input"], "value" | "onChange" | "className" | "type" | "placeholder"> & {
  label: string
  placeholder?: string
  value: string
  onChange: (value: string) => void
  trailing?: ReactNode
  className?: string
}) {
  return (
    <label
      className={cn(
        "flex h-9 min-w-0 items-center gap-2 text-[var(--muted)] transition-shadow",
        // The web keeps its own outlined field; native gets Telegram's pill.
        process.env.ONE_PLATFORM === "web"
          ? "rounded-md border border-[var(--rule)] bg-[var(--bg)] px-2.5 shadow-xs focus-within:border-[var(--ink-2)]"
          : cn(
              "rounded-full bg-[var(--surface-2)] ps-3 focus-within:ring-2 focus-within:ring-[var(--accent-soft)]",
              trailing == null ? "pe-3" : "pe-1",
            ),
        className,
      )}
    >
      <span className="flex shrink-0">
        <Icon name="search" size={16} />
      </span>
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        // Empty, dir=auto is LTR: follow the page until something is typed.
        dir={value === "" ? undefined : "auto"}
        className="h-full w-full min-w-0 bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--muted)]"
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        {...input}
      />
      {trailing}
    </label>
  )
}
