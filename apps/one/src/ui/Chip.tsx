import { Badge } from "./Badge.tsx"
import { cn } from "./cn.ts"
import { own } from "./own.tsx"
import { Icon, type IconName } from "./Icon.tsx"

/** A filter or a Folder: on or off; without `on`, a small button that does something. 36 to look at, 44 to press. */
export function Chip({
  label,
  on,
  onClick,
  icon,
  count,
  countLabel,
  end,
  quiet = false,
}: {
  label: string
  on?: boolean
  onClick: () => void
  icon?: IconName
  count?: number
  /** What the count is ("6 unread"). */
  countLabel?: string
  /** After the word: what a press takes away. */
  end?: IconName
  /** Off, only its word: a row of tabs. */
  quiet?: boolean
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className="group inline-flex min-h-hit shrink-0 items-center rounded-pill text-sub font-medium whitespace-nowrap"
      onClick={onClick}
    >
      <span
        className={cn(
          "flex h-9 items-center gap-1.5 rounded-pill px-3 transition-transform duration-snappy ease-snappy group-active:scale-[0.97] group-active:transition-none",
          on ? "bg-ink text-bg" : quiet ? "text-ink" : "bg-field text-ink",
        )}
      >
        {icon ? <Icon name={icon} size={18} /> : null}
        {own(label)}
        {end ? <Icon name={end} size={16} /> : null}
        <Badge shown={!!count} count={count} label={countLabel ?? String(count ?? "")} tone={on ? "accent" : "muted"} />
      </span>
    </button>
  )
}
