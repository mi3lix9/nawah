const swatch =
  "h-9 w-9 cursor-pointer rounded-full border border-[var(--rule-strong)] bg-transparent p-0.5 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"

/** The browser's color picker, as a round swatch. */
export const ColorInput = ({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) => (
  <input
    type="color"
    aria-label={label}
    className={swatch}
    value={value}
    onChange={(e) => onChange(e.currentTarget.value.toLowerCase())}
  />
)
