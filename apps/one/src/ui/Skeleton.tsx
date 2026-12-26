import { cn } from "./cn.ts"
import { word } from "./words.ts"

/** A grey shape where something will be. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-tight bg-[color-mix(in_srgb,var(--ink)_9%,transparent)]", className)}
    />
  )
}

const WIDTHS = ["w-1/2", "w-2/3", "w-2/5", "w-3/5"]

/** A list on its first load, in its own shape: chat rows (`photo`) or settings rows. `label` says what is loading. */
export const SkeletonRows = ({
  rows = 4,
  photo = false,
  label,
}: {
  rows?: number
  photo?: boolean
  label?: string
}) => (
  <div role="status" aria-label={label ?? word("loading")} className="flex flex-col">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className={cn("flex items-center gap-3 px-3", photo ? "min-h-row" : "min-h-13")}>
        <Skeleton className={photo ? "h-photo w-photo rounded-pill" : "h-6 w-6"} />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className={cn("h-3.5", WIDTHS[i % WIDTHS.length])} />
          {photo ? <Skeleton className={cn("h-3", WIDTHS[(i + 1) % WIDTHS.length])} /> : null}
        </div>
      </div>
    ))}
  </div>
)
