// Native has no <input type="color">: a round swatch that opens a menu of colors (the presets' accents and more).
import { Menu } from "../../ui/index.ts"

const COLORS = [
  "#3b82f6",
  "#0ea5e9",
  "#14b8a6",
  "#22c55e",
  "#84cc16",
  "#eab308",
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#a855f7",
  "#6366f1",
  "#64748b",
  "#dbeafe",
  "#dcfce7",
  "#fef9c3",
  "#fce7f3",
]

export const ColorInput = ({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) => (
  <Menu
    label={label}
    align="start"
    items={COLORS.map((c) => ({ value: c, label: c }))}
    onPick={onChange}
    trigger={
      <button
        type="button"
        aria-label={label}
        className="h-9 w-9 rounded-full border border-[var(--rule-strong)] p-0.5"
      >
        <span className="block h-full w-full rounded-full" style={{ background: value }} />
      </button>
    }
  />
)
