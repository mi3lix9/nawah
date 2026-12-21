// Port of apps/web/src/features/settings/list.ts: the shadcn settings card, its rows and Telegram's colored tiles.
// Group settings and its sheets use the same card and rows.
import type { ReactNode } from "react"
import { navigate } from "../../app/nav.ts"
import { cn, Icon, type IconName } from "../../ui/index.ts"

/** A link that navigates in-app (pushes on native). */
export const RowLink = ({
  href,
  className,
  children,
  ...aria
}: {
  href: string
  className?: string
  children: ReactNode
  "aria-label"?: string
  "aria-current"?: "page"
}) => (
  <a
    href={href}
    className={className}
    {...aria}
    onClick={(e) => {
      e.preventDefault()
      void navigate(href)
    }}
  >
    {children}
  </a>
)

/** A small heading, bordered rows, an optional hint under it. */
export const SettingsGroup = ({
  title,
  label,
  hint,
  action,
  children,
}: {
  title?: string | undefined
  label?: string | undefined
  hint?: string
  action?: ReactNode
  children: ReactNode
}) => (
  <section aria-label={label ?? title}>
    {title ? (
      <div className="flex items-center gap-2 px-1 pb-2">
        <h3
          dir="auto"
          className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--muted)] max-md:text-[14px]"
        >
          {title}
        </h3>
        {action}
      </div>
    ) : null}
    <ul className="overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--bg)] shadow-xs">{children}</ul>
    {hint ? <p className="px-1 pt-2 text-xs leading-relaxed text-[var(--muted)]">{hint}</p> : null}
  </section>
)

/** A white icon on a colored rounded square, like Telegram's settings list. */
export const Tile = ({ icon, color, size = 28 }: { icon: IconName; color: string; size?: number }) => (
  <span
    aria-hidden="true"
    className="flex shrink-0 items-center justify-center rounded-lg text-white"
    style={{ background: color, width: size, height: size }}
  >
    <Icon name={icon} size={Math.round(size * 0.57)} />
  </span>
)

export const Chevron = ({ className }: { className?: string }) => (
  <span aria-hidden="true" className={cn("inline-flex text-[var(--muted)] rtl:-scale-x-100", className)}>
    <Icon name="chevronRight" size={16} />
  </span>
)

/** One row: lead, label over an optional sub line, trailing. A link with `href`, a button with `onClick`, plain otherwise. */
export const SettingsRow = (o: {
  label: ReactNode
  icon?: IconName
  lead?: ReactNode
  sub?: ReactNode
  trailing?: ReactNode
  href?: string
  onClick?: () => void
  tone?: "accent" | "danger"
  ariaLabel?: string
  /** Shows a ›: on phones only, or always (a row that opens a dialog). */
  chevron?: boolean | "always"
  /** Extra classes on the <li> (Group settings' Rooms cards round their own rows). */
  className?: string
}) => {
  const cls = cn(
    "flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-start text-sm transition-colors max-md:min-h-[54px] max-md:px-4 max-md:text-[16px] max-md:gap-3.5",
    (o.href || o.onClick) && "hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none",
    o.tone === "accent" && "text-[var(--accent)]",
    o.tone === "danger" && "text-[var(--danger)]",
  )
  const lead =
    o.lead ??
    (o.icon ? (
      <span
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg max-md:h-[30px] max-md:w-[30px]",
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
        {o.sub ? (
          <span className="block truncate text-xs text-[var(--muted)] max-md:text-[13.5px]">{o.sub}</span>
        ) : null}
      </span>
      {o.trailing}
      {o.chevron ? <Chevron className={o.chevron !== "always" ? "md:hidden" : undefined} /> : null}
    </>
  )
  return (
    <li
      aria-label={!o.href && !o.onClick ? o.ariaLabel : undefined}
      className={cn("border-b border-[var(--rule)] last:border-b-0", o.className)}
    >
      {o.href ? (
        <RowLink href={o.href} className={cls} {...(o.ariaLabel ? { "aria-label": o.ariaLabel } : {})}>
          {content}
        </RowLink>
      ) : o.onClick ? (
        <button type="button" aria-label={o.ariaLabel} className={cls} onClick={o.onClick}>
          {content}
        </button>
      ) : (
        <div className={cls}>{content}</div>
      )}
    </li>
  )
}
