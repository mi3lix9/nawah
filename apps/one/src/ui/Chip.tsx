import { Badge } from "./Badge.tsx"
import { cn } from "./cn.ts"
import { own } from "./own.tsx"
import { Icon, type IconName } from "./Icon.tsx"

const web = process.env.ONE_PLATFORM === "web"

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
      // In a row that scrolls sideways TalkBack stops at a button and then at the words in it: the name is said once.
      {...(web ? {} : { "aria-label": count ? `${label}, ${countLabel ?? count}` : label })}
      className="group inline-flex min-h-hit min-w-hit shrink-0 items-center justify-center rounded-pill text-sub font-medium whitespace-nowrap"
      onClick={onClick}
    >
      <span
        {...(web ? {} : { "aria-hidden": true as const })}
        className={cn(
          "flex h-9 items-center gap-1.5 rounded-pill px-3 transition-transform duration-snappy ease-snappy group-active:scale-[0.97] group-active:transition-none",
          on ? "bg-ink text-bg" : quiet ? "text-ink" : "bg-field text-ink",
        )}
      >
        {icon ? <Icon name={icon} size={18} /> : null}
        {/* With a name in it, of any length: what takes it away stays in sight. */}
        {end ? <span className="max-w-60 min-w-0 truncate">{own(label)}</span> : own(label)}
        {end ? <Icon name={end} size={16} /> : null}
        <Badge shown={!!count} count={count} label={countLabel ?? String(count ?? "")} tone={on ? "accent" : "muted"} />
      </span>
    </button>
  )
}
