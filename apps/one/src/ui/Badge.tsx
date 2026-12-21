import { cn } from "./cn.ts"

/** A count pill. `tone: "mention"` is the @ marker. */
export function Badge({
  count,
  tone = "accent",
  label,
  className,
}: {
  count?: number
  tone?: "accent" | "muted" | "mention"
  label: string
  className?: string
}) {
  return (
    <span
      aria-label={label}
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold max-md:h-[22px] max-md:min-w-[22px] max-md:px-[7px] max-md:text-[12.5px]",
        tone === "muted"
          ? "bg-[var(--rule-strong)] text-[var(--ink-2)]"
          : "bg-[var(--accent)] text-[var(--accent-ink)]",
        className,
      )}
    >
      {tone === "mention" ? "@" : String(count ?? "")}
    </span>
  )
}
