import { cn } from "./cn.ts"

/** Unread: a count, "@" for a mention, or both joined ("@ 4"). `muted` is quiet. `label` says it in words; empty where the words are beside it. */
export function Badge({
  count,
  mention = false,
  tone = "accent",
  label,
  className,
}: {
  count?: number
  mention?: boolean
  /** `mention` is the older way to say "@" alone. */
  tone?: "accent" | "muted" | "mention"
  label: string
  className?: string
}) {
  const at = mention || tone === "mention"
  const n = tone === "mention" ? undefined : count
  return (
    <span
      {...(label === "" ? { "aria-hidden": true } : { role: "img" as const, "aria-label": label })}
      // Numbers and "@" read the same way in Arabic.
      dir="ltr"
      className={cn(
        "inline-flex h-5.5 min-w-5.5 shrink-0 items-center justify-center rounded-pill px-1.5 text-meta leading-none font-semibold",
        tone === "muted" && !at
          ? "bg-[color-mix(in_srgb,var(--ink)_14%,var(--bg))] text-ink-2"
          : "bg-accent text-accent-ink",
        className,
      )}
    >
      {[at ? "@" : null, n === undefined ? null : n > 999 ? "999+" : String(n)].filter(Boolean).join(" ")}
    </span>
  )
}
