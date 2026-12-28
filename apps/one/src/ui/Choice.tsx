import type { ReactNode } from "react"
import { haptic } from "../motion/index.ts"
import { Tick } from "./Check.tsx"
import { cn } from "./cn.ts"
import { Icon, type IconName } from "./Icon.tsx"
import { pressRow, ringInside } from "./press.ts"
import { RADIOS, useRadios } from "./radio.ts"
import { RowGroup } from "./Row.tsx"

export interface ChoiceOption<V extends string> {
  readonly value: V
  readonly label: string
  readonly sub?: string
  readonly icon?: IconName
  readonly lead?: ReactNode
}

/** One of many, as rows: one Tab stop, and the arrow keys pick. */
export function Choice<V extends string>({
  label,
  value,
  options,
  disabled = false,
  onPick,
  className,
}: {
  label: string
  value: V | null
  options: ReadonlyArray<ChoiceOption<V>>
  disabled?: boolean
  onPick: (value: V) => void
  /** On a sheet, "bg-field": its own ground is the rows' usual one. */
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
    <RowGroup label={label} role={RADIOS} {...(className ? { className } : {})}>
      {options.map((o, i) => (
        <button
          key={o.value}
          {...radio(i)}
          disabled={disabled}
          className={cn(
            "flex min-h-13 w-full items-center gap-3 px-3 py-2 text-start text-ink",
            disabled ? "opacity-55" : pressRow,
            ringInside,
          )}
        >
          {o.lead ?? (o.icon ? <Icon name={o.icon} size={22} className="text-ink-2" /> : null)}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-body leading-snug wrap-anywhere">
              {/* A name keeps its own direction: "@handle", an emoji at its end. */}
              <bdi>{o.label}</bdi>
            </span>
            {o.sub ? (
              <span className="text-meta leading-snug wrap-anywhere text-muted">
                <bdi>{o.sub}</bdi>
              </span>
            ) : null}
          </span>
          <Tick on={o.value === value} round />
        </button>
      ))}
    </RowGroup>
  )
}
