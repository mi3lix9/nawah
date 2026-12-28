// Native has no <input type="color">: a swatch that opens a sheet of colors, by name.
import { themeName } from "@nawah/client"
import { PRESETS } from "@nawah/ui/theme"
import { useState } from "react"
import { cn, Icon, press, Sheet, useRadios } from "../../../ui/index.ts"
import { RADIOS } from "../../../ui/radio.ts"

/** The ready themes' buttons and wallpapers: every one already goes with the rest of the app. */
const COLORS: ReadonlyArray<readonly [value: string, name: string]> = PRESETS.flatMap((p) => [
  [p.accent, themeName(p.name)] as const,
  ...(p.wallpaper?.colors.slice(0, 2) ?? []).map((c, i) => [c, `${themeName(p.name)} ${i + 2}`] as const),
]).filter(([c], i, all) => all.findIndex(([x]) => x === c) === i)

export const ColorInput = ({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) => {
  const [open, setOpen] = useState(false)
  const radio = useRadios(
    COLORS.map(([c]) => c),
    value,
    (c) => {
      onChange(c)
      setOpen(false)
    },
  )
  return (
    <>
      <button
        type="button"
        aria-label={label}
        className={cn("h-hit w-hit shrink-0 rounded-control border border-control p-1", press)}
        onClick={() => setOpen(true)}
      >
        <span className="block h-full w-full rounded-tight" style={{ background: value }} />
      </button>
      <Sheet open={open} onCancel={() => setOpen(false)} label={label} title={label}>
        <div role={RADIOS} aria-label={label} className="flex flex-wrap gap-2 p-3">
          {COLORS.map(([c, name], i) => (
            <button
              key={c}
              {...radio(i)}
              aria-label={name}
              className={cn(
                "flex h-hit w-hit items-center justify-center rounded-pill border-2 p-1",
                c === value ? "border-ink" : "border-transparent",
                press,
              )}
            >
              <span
                className="flex h-full w-full items-center justify-center rounded-pill border border-rule"
                style={{ background: c }}
              >
                {c === value ? <Icon name="check" size={16} /> : null}
              </span>
            </button>
          ))}
        </div>
      </Sheet>
    </>
  )
}
