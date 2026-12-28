import { Link } from "one"
import type { ReactNode } from "react"
import { haptic } from "../motion/index.ts"
import { Button } from "./Button.tsx"
import { Tick } from "./Check.tsx"
import { cn } from "./cn.ts"
import { Icon, type IconName } from "./Icon.tsx"
import { chosenRow, pressRow, ringInside } from "./press.ts"
import { SwitchMark } from "./Switch.tsx"
import { own } from "./own.tsx"
import { word } from "./words.ts"

/** What pressing the row does: one of these, never two. */
type Act =
  | { onClick?: () => void; href?: string; on?: never; check?: never; onToggle?: never }
  /** A switch. */
  | { on: boolean; onToggle: (on: boolean) => void; onClick?: never; href?: never; check?: never }
  /** A checkbox. */
  | { check: boolean; onToggle: (on: boolean) => void; onClick?: never; href?: never; on?: never }

export type RowProps = Act & {
  label: ReactNode
  /** One short sentence under the name. */
  sub?: ReactNode
  /** What it is set to now. */
  value?: ReactNode
  icon?: IconName
  /** In the icon's place: a `Photo`, an emoji. */
  lead?: ReactNode
  /** After the name: `BotTag`, "Admin". */
  tag?: ReactNode
  /** `danger` for what takes something away, `accent` for adding ("Add a Room"). */
  tone?: "plain" | "danger" | "accent"
  /** The page it leads to is the open one. */
  current?: boolean
  disabled?: boolean
  /** A press does something here and leads nowhere: no chevron. */
  flat?: boolean
  /** A control of its own beside the row ("Unblock", More): never inside it. */
  end?: ReactNode
  /** It didn't save: said under the row, with a way to try again. */
  error?: string
  onRetry?: () => void
}

/** One line of a settings list. The whole row is one target; the name wraps, and the value is the last thing cut. */
export function Row(p: RowProps) {
  const { label, sub, value, icon, lead, tag, tone = "plain", current, disabled, flat, end, error, onRetry } = p
  const toggles = p.on !== undefined || p.check !== undefined
  const presses = toggles || p.onClick !== undefined || p.href !== undefined
  const color = tone === "danger" ? "text-danger" : tone === "accent" ? "text-accent-text" : "text-ink"
  const inner = (
    <>
      {lead ?? (icon ? <Icon name={icon} size={22} className={tone === "plain" ? "text-ink-2" : undefined} /> : null)}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("text-body leading-snug wrap-anywhere", tone === "accent" && "font-semibold")}>
          {own(label)}
          {/* A space, not a margin: on a line of its own the tag starts where the name does. */}
          {tag ? <span className="[word-spacing:4px]"> </span> : null}
          {tag ? <span className="inline-flex align-middle">{tag}</span> : null}
        </span>
        {sub ? <span className="text-meta leading-snug wrap-anywhere text-muted">{own(sub)}</span> : null}
      </span>
      {value === undefined || value === "" ? null : (
        <span
          data-row-value=""
          className={cn(
            "line-clamp-2 max-w-[45%] shrink-0 text-choice leading-snug wrap-anywhere text-muted",
            // Android measures end-aligned text too narrow and cuts it.
            process.env.ONE_PLATFORM !== "android" && "text-end",
          )}
        >
          {own(value)}
        </span>
      )}
      {p.on === undefined ? null : <SwitchMark on={p.on} />}
      {p.check === undefined ? null : <Tick on={p.check} />}
      {presses && !toggles && !flat && tone === "plain" ? (
        <Icon name="chevronRight" size={18} className="text-muted rtl:-scale-x-100" />
      ) : null}
    </>
  )
  const look = cn(
    // Not `flex-1`: Android would count only the smallest height, and the group would cut its last row.
    "flex min-h-13 w-full min-w-0 flex-auto items-center gap-3 px-3 py-2 text-start",
    color,
    disabled && "opacity-55",
    presses && !disabled && pressRow,
    current && chosenRow,
    ringInside,
  )
  // The group cuts its corners round: the focus ring of its first and last row goes along.
  const round = { borderRadius: "inherit" }
  const row = !presses ? (
    <div className={look}>{inner}</div>
  ) : p.href !== undefined && !disabled ? (
    <Link href={p.href as never} asChild>
      <a href={p.href} aria-current={current ? "page" : undefined} className={look} style={round}>
        {inner}
      </a>
    </Link>
  ) : (
    <button
      type="button"
      disabled={disabled === true}
      {...(p.on === undefined ? {} : { role: "switch" as const, "aria-checked": p.on })}
      {...(p.check === undefined ? {} : { role: "checkbox" as const, "aria-checked": p.check })}
      {...(current ? { "aria-current": "page" as const } : {})}
      className={look}
      style={round}
      onClick={() => {
        if (p.on === undefined && p.check === undefined) return p.onClick?.()
        haptic("select")
        p.onToggle?.(!(p.on ?? p.check))
      }}
    >
      {inner}
    </button>
  )
  return (
    <div className="flex flex-col">
      {end == null ? (
        row
      ) : (
        // With large text the words need the width: then the button stands under them.
        <div className="flex flex-wrap items-center gap-x-1 pe-2" style={round}>
          <div data-row-words="" className="flex min-w-0 flex-[1_1_8rem]" style={round}>
            {row}
          </div>
          <div className="ms-auto flex shrink-0 items-center gap-1 py-1">{end}</div>
        </div>
      )}
      {error ? (
        <div role="alert" className="flex items-center gap-2 px-3 pb-2 text-sub text-danger">
          <span className="min-w-0 flex-1 wrap-anywhere">{error}</span>
          {onRetry ? <Button onClick={onRetry}>{word("tryAgain")}</Button> : null}
        </div>
      ) : null}
    </div>
  )
}

/** Rows on one card, with a line between them. `label` names a group of choices for a screen reader. */
export function RowGroup({
  label,
  role,
  className,
  children,
}: {
  label?: string
  role?: "group" | "radiogroup"
  className?: string
  children: ReactNode
}) {
  return (
    <div
      {...(role || label ? { role: role ?? "group" } : {})}
      {...(label ? { "aria-label": label } : {})}
      className={cn(
        "flex flex-col divide-y divide-glass-border overflow-hidden rounded-card bg-bubble *:first:rounded-t-card *:last:rounded-b-card",
        className,
      )}
    >
      {children}
    </div>
  )
}
