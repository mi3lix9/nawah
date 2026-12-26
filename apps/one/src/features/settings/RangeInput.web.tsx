/** A 0–100 slider in steps of 5, as the web's. */
export const RangeInput = ({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (v: number) => void
}) => (
  <input
    type="range"
    min={0}
    max={100}
    step={5}
    aria-label={label}
    className="h-hit w-full max-w-64 accent-[var(--accent)] sm:w-64"
    value={value}
    onChange={(e) => onChange(Math.round(Number(e.currentTarget.value)))}
  />
)
