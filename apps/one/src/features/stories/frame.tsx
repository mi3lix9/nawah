// The screen a Story is seen and made on: the picture, nine by sixteen, and what can be done with it under it (beside it on a
// phone on its side).
import type { StoryAudience } from "@nawah/contracts"
import type { ReactNode } from "react"
import { useLayout } from "../../app/layout.ts"
import { cn, type IconName } from "../../ui/index.ts"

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
export const StoryCard = ({ children }: { children: ReactNode }) => (
  <div className="relative h-full w-full overflow-hidden rounded-card bg-stage-ctl select-none">{children}</div>
)

/** Who may see it. */
export const AUDIENCE_ICON: Readonly<Record<StoryAudience["_tag"], IconName>> = {
  contacts: "contacts",
  closeFriends: "star",
  selected: "userCheck",
  groups: "users",
}
/** What a field on black or on a color says while it is empty. */
export const HINT = "placeholder:text-stage-hint placeholder:opacity-100"
/** A field and a soft button on black. */
export const FIELD = `bg-[color-mix(in_srgb,var(--stage-ink)_16%,var(--stage))] text-stage-ink ${HINT}`

const NATIVE = process.env.ONE_PLATFORM !== "web"
/** The field's own hint, or none where `StageHint` draws it. */
export const hintOf = (words: string) => (NATIVE ? {} : { placeholder: words })
/** Android draws every placeholder in the system's grey, unreadable here, and iOS never in the middle (One 3.11.1): this
 *  lies over the empty field. */
export const StageHint = ({ words, value, className }: { words: string; value: string; className: string }) =>
  NATIVE && value === "" ? (
    <span aria-hidden="true" className={cn("pointer-events-none absolute text-stage-hint", className)}>
      {words}
    </span>
  ) : null
