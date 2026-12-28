import { Appear } from "./Appear.tsx"
import { cn } from "./cn.ts"

/** Unread: a count, "@" for a mention, both joined ("@ 4"), or a dot. `muted` is quiet. `label` says it in words; empty where
 *  the words are beside it. It comes and goes by `shown`, so it stays in its place in the code: `{n > 0 ? <Badge/> : null}`
 *  would only blink. A number that changes just changes. */
export function Badge({
  shown = true,
  fresh = false,
  dot = false,
  count,
  most = 999,
  mention = false,
  tone = "accent",
  label,
  className,
  place,
}: {
  shown?: boolean
  /** What it is on was drawn because this came (a chat that moved to the top of the list). */
  fresh?: boolean
  /** Something new, without a number. */
  dot?: boolean
  count?: number | undefined
  /** Over this it says "99+", "999+". */
  most?: number
  mention?: boolean
  /** `mention` is the older way to say "@" alone. */
  tone?: "accent" | "muted" | "mention"
  label: string
  className?: string
  /** Where it stands: the box that comes and goes. */
  place?: string
}) {
  const at = mention || tone === "mention"
  const n = tone === "mention" ? undefined : count
  const quiet = tone === "muted" && !at
  return (
    <Appear shown={shown} fresh={fresh} className={cn("shrink-0", place)}>
      <span
        {...(label === "" ? { "aria-hidden": true } : { role: "img" as const, "aria-label": label })}
        // Numbers and "@" read the same way in Arabic.
        dir="ltr"
        data-badge=""
        className={cn(
          dot
            ? cn("h-2.5 w-2.5 rounded-pill", quiet ? "bg-control" : "bg-accent")
            : cn(
                "inline-flex h-5.5 min-w-5.5 shrink-0 items-center justify-center rounded-pill px-1.5 text-aside leading-none font-semibold",
                quiet ? "bg-[color-mix(in_srgb,var(--ink)_14%,var(--bg))] text-ink-2" : "bg-accent text-accent-ink",
              ),
          className,
        )}
      >
        {dot
          ? null
          : [at ? "@" : null, n === undefined ? null : n > most ? `${most}+` : String(n)].filter(Boolean).join(" ")}
      </span>
    </Appear>
  )
}
