/** 0 to 100, in steps of 5. */
export const RangeInput = ({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number) => void
}) => (
  <input
    type="range"
    min={0}
    max={100}
    step={5}
    aria-label={label}
    className="h-hit w-full accent-[var(--accent)]"
    value={value}
    onChange={(e) => onChange(Math.round(Number(e.currentTarget.value)))}
  />
)
