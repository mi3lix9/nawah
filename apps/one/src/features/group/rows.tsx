// Port of apps/web/src/features/settings/list.ts (SettingsGroup, SettingsRow) for Group settings and its sheets.
import type { ReactNode } from "react"
import { cn, Icon, type IconName } from "../../ui/index.ts"

/** A shadcn card: small heading, bordered rows. */
export const SettingsGroup = ({
  title,
  label,
  action,
  children,
}: {
  title?: string | undefined
  label?: string | undefined
  action?: ReactNode
  children: ReactNode
}) => (
  <section aria-label={label ?? title}>
    {title ? (
      <div className="flex items-center gap-2 px-1 pb-2">
        <h3 dir="auto" className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--muted)]">
          {title}
        </h3>
        {action}
      </div>
    ) : null}
    <ul className="overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--bg)] shadow-xs">{children}</ul>
  </section>
)

/** One row: lead, label over an optional sub line, trailing. A button with `onClick`, plain otherwise. */
export const SettingsRow = (o: {
  label: ReactNode
  icon?: IconName
  lead?: ReactNode
  sub?: ReactNode
  trailing?: ReactNode
  onClick?: () => void
  tone?: "accent" | "danger"
  ariaLabel?: string
  /** Extra classes on the <li> (Rooms cards round their own rows). */
  className?: string
}) => {
  const cls = cn(
    "flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-start text-sm transition-colors",
    o.onClick && "hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none",
    o.tone === "accent" && "text-[var(--accent)]",
    o.tone === "danger" && "text-[var(--danger)]",
  )
  const lead =
    o.lead ??
    (o.icon ? (
      <span
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
          o.tone ? "bg-[color-mix(in_srgb,currentColor_12%,transparent)]" : "bg-[var(--surface-2)]",
        )}
      >
        <Icon name={o.icon} size={16} />
      </span>
    ) : null)
  const content = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{o.label}</span>
        {o.sub ? <span className="block truncate text-xs text-[var(--muted)]">{o.sub}</span> : null}
      </span>
      {o.trailing}
    </>
  )
  return (
    <li
      aria-label={o.onClick ? undefined : o.ariaLabel}
      className={cn("border-b border-[var(--rule)] last:border-b-0", o.className)}
    >
      {o.onClick ? (
        <button type="button" aria-label={o.ariaLabel} className={cls} onClick={o.onClick}>
          {content}
        </button>
      ) : (
        <div className={cls}>{content}</div>
      )}
    </li>
  )
}
