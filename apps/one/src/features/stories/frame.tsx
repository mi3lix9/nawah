// The screen a Story is seen and made on: the picture, nine by sixteen, and what can be done with it under it (beside it on a
// phone on its side).
import type { ReactNode, Ref } from "react"
import { useLayout } from "../../app/layout.ts"
import { cn } from "../../ui/index.ts"

/** What the bar and the panel take of the height. */
const REST = 140

export const StoryFrame = ({ children, panel }: { children: ReactNode; panel: ReactNode }) => {
  const short = useLayout().size === "short"
  return (
    <div className={cn("flex min-h-0 flex-1 justify-center gap-2 p-2", short ? "flex-row" : "flex-col items-center")}>
      <div
        className={cn("relative flex min-h-0 flex-1", short ? "max-w-110" : "w-full")}
        style={short ? {} : { maxWidth: `max(280px, calc((100vh - ${REST}px) * 0.5625))` }}
      >
        {children}
      </div>
      <div
        className={cn("flex shrink-0 flex-col gap-2", short ? "w-80 justify-end" : "w-full")}
        style={short ? {} : { maxWidth: `max(280px, calc((100vh - ${REST}px) * 0.5625))` }}
      >
        {panel}
      </div>
    </div>
  )
}

/** The picture itself, with its corners. */
export const StoryCard = ({
  children,
  className,
  ref,
}: {
  children: ReactNode
  className?: string
  ref?: Ref<HTMLDivElement>
}) => (
  <div ref={ref} className={cn("relative h-full w-full overflow-hidden rounded-card bg-stage-ctl select-none", className)}>
    {children}
  </div>
)

/** Under words over a picture, whatever is on it. */
export const SHADE = "from-[color-mix(in_srgb,var(--stage)_73%,transparent)] to-transparent"
/** A field and a soft button on black. */
export const FIELD =
  "bg-[color-mix(in_srgb,var(--stage-ink)_16%,var(--stage))] text-stage-ink placeholder:text-[color-mix(in_srgb,var(--stage-ink)_75%,var(--stage))] placeholder:opacity-100"
