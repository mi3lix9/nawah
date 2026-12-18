import { cn } from "./cn.ts"
import { Icon, type IconName } from "./Icon.tsx"

export interface Tab {
  readonly value: string
  readonly label: string
  readonly icon?: IconName
  /** A small count beside the label (Group settings' Members 6). */
  readonly count?: number
}

/**
 * The web's segmented tabs (Group settings, New). Plain HTML so Android/iOS draw the same control instead of
 * Material/UIKit tabs. The caller renders the panel (`role="tabpanel"`) for `value`.
 */
export function Tabs({
  label,
  value,
  onValueChange,
  tabs,
  className,
}: {
  label: string
  value: string
  onValueChange: (value: string) => void
  tabs: ReadonlyArray<Tab>
  className?: string
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("inline-flex h-9 items-center rounded-lg bg-[var(--surface-2)] p-1 text-[var(--muted)]", className)}
    >
      {tabs.map((t) => {
        const on = t.value === value
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onValueChange(t.value)}
            className={cn(
              "inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border px-3 text-sm font-medium whitespace-nowrap transition-[color,background-color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
              on
                ? "border-[color-mix(in_srgb,var(--rule)_70%,transparent)] bg-[var(--bg)] text-[var(--ink)] shadow-sm"
                : "border-transparent hover:text-[var(--ink)]",
            )}
          >
            {t.icon ? <Icon name={t.icon} size={15} /> : null}
            {t.label}
            {t.count === undefined ? null : (
              <span className="rounded-full bg-[var(--surface-2)] px-1.5 text-[11px] font-semibold text-[var(--ink-2)]">
                {t.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
