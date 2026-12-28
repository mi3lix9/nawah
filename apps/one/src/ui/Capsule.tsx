import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { GlassFill } from "./GlassFill"
import { pressRow, ringInside } from "./press.ts"

/** The floating glass header of a conversation: Back, who it is (one button, to the details), actions, and a line under
 *  them for the pin. The messages run under it. */
export function Capsule({
  start,
  photo,
  title,
  tag,
  sub,
  onOpen,
  openLabel,
  end,
  below,
  className,
}: {
  start?: ReactNode
  photo?: ReactNode
  title: ReactNode
  tag?: ReactNode
  sub?: ReactNode
  onOpen?: () => void
  /** What pressing the name does ("Details"), said after it. */
  openLabel?: string
  end?: ReactNode
  below?: ReactNode
  className?: string
}) {
  const who = (
    <>
      {photo}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span dir="auto" className="min-w-0 truncate text-head leading-tight font-semibold">
            {title}
          </span>
          {tag}
        </span>
        {sub ? <span className="truncate text-headsub leading-tight text-ink-2">{sub}</span> : null}
      </span>
      {openLabel ? <span className="sr-only">, {openLabel}</span> : null}
    </>
  )
  const look = "flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-control px-1 text-start text-ink"
  return (
    <header data-glass="" className={cn("glass relative overflow-hidden rounded-card", className)}>
      <GlassFill radius={22} />
      <div className="relative flex min-h-bar items-center px-1">
        {start}
        {/* Around the button: what is in one is only its name to a screen reader. */}
        <h1
          {...(typeof title === "string" ? { "aria-label": title } : {})}
          className="m-0 flex min-w-0 flex-1 text-body font-normal"
        >
          {onOpen ? (
            <button type="button" className={cn(look, pressRow, ringInside)} onClick={onOpen}>
              {who}
            </button>
          ) : (
            <span className={look}>{who}</span>
          )}
        </h1>
        {end}
      </div>
      {below ? <div className="relative border-t border-glass-border">{below}</div> : null}
    </header>
  )
}
