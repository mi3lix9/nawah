import { cn } from "../../../ui/index.ts"
import { ringInside } from "../../../ui/press.ts"

/** The browser's own color picker behind a swatch. */
export const ColorInput = ({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) => (
  <input
    type="color"
    aria-label={label}
    className={cn(
      "h-hit w-hit shrink-0 cursor-pointer rounded-control border border-control bg-transparent p-1",
      ringInside,
    )}
    value={value}
    onChange={(e) => onChange(e.currentTarget.value.toLowerCase())}
  />
)
