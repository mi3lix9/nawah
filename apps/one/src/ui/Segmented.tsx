import { haptic } from "../motion/index.ts"
import { cn } from "./cn.ts"
import { Icon, type IconName } from "./Icon.tsx"
import { press } from "./press.ts"
import { own } from "./own.tsx"
import { RADIOS, useRadios } from "./radio.ts"

export interface Segment<V extends string> {
  readonly value: V
  readonly label: string
  readonly icon?: IconName
  /** A small count beside the label (Group settings' Members 6). */
  readonly count?: number
}

/** One of two to four short words, side by side. `tabs`: it switches the panel under it (`role="tabpanel"`). */
export function Segmented<V extends string>({
  label,
  value,
  options,
  onPick,
  tabs = false,
  className,
}: {
  label: string
  value: V
  options: ReadonlyArray<Segment<V>>
  onPick: (value: V) => void
  tabs?: boolean
  className?: string
}) {
  const radio = useRadios(
    options.map((o) => o.value),
    value,
    (v) => {
      haptic("select")
      onPick(v)
    },
  )
  return (
    <div
      role={tabs ? "tablist" : RADIOS}
      aria-label={label}
      className={cn("flex min-w-0 overflow-x-auto rounded-pill bg-field p-1", className)}
    >
      {options.map((o, i) => {
        const on = o.value === value
        const { role: _role, "aria-checked": _checked, ...keys } = radio(i)
        return (
          <button
            key={o.value}
            {...keys}
            {...(tabs ? { role: "tab" as const, "aria-selected": on } : { role: "radio" as const, "aria-checked": on })}
            className={cn(
              "flex min-h-hit flex-1 items-center justify-center gap-2 rounded-pill px-3 text-center text-choice whitespace-nowrap text-ink",
              press,
              // The line is what tells the picked one apart in dark, where the two greys are close.
              on ? "bg-bg font-semibold ring-1 ring-control ring-inset" : "font-medium",
            )}
          >
            {o.icon ? <Icon name={o.icon} size={18} /> : null}
            {own(o.label)}
            {o.count === undefined ? null : <span className="text-headsub font-semibold text-muted">{o.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
