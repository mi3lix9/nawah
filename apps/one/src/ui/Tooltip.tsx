import type { PartElementProps } from "one/jsx"
import { Tooltip as OneTooltip } from "one/ui"
import type { ReactElement } from "react"

/** A hover/focus hint on `children` (an element that takes a ref). Native: the system tooltip and a11y hint. */
export function Tooltip({
  label,
  side = "top",
  children,
}: {
  label: string
  side?: "top" | "bottom" | "inline-start" | "inline-end"
  children: ReactElement<PartElementProps>
}) {
  return (
    <OneTooltip.Root>
      <OneTooltip.Trigger render={children} />
      <OneTooltip.Popup
        side={side}
        sideOffset={6}
        className="z-50 rounded-tight bg-[var(--ink)] px-3 py-1.5 text-tiny text-[var(--bg)] shadow-[var(--shadow)]"
      >
        {label}
      </OneTooltip.Popup>
    </OneTooltip.Root>
  )
}
