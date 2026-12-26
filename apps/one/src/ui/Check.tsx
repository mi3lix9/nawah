import { haptic } from "../motion/index.ts"
import { cn } from "./cn.ts"
import { Icon } from "./Icon.tsx"

/** The tick of a checkbox (square) or of one of many (round); the control around it carries the state. */
export function Tick({ on, round = false }: { on: boolean; round?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex h-6.5 w-6.5 shrink-0 items-center justify-center border-2",
        round ? "rounded-pill" : "rounded-tight",
        on ? "border-(--accent) bg-(--accent) text-(--accent-ink)" : "border-(--control)",
      )}
    >
      {on ? <Icon name="check" size={17} /> : null}
    </span>
  )
}

/** A checkbox with its words. In a list use `Row` with `check`. */
export function Check({
  label,
  checked,
  onToggle,
  disabled,
}: {
  label: string
  checked: boolean
  onToggle: (checked: boolean) => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled === true}
      className="inline-flex min-h-hit items-center gap-3 rounded-control text-start text-sub text-(--ink) disabled:opacity-50"
      onClick={() => {
        haptic("select")
        onToggle(!checked)
      }}
    >
      <Tick on={checked} />
      <span className="min-w-0 wrap-anywhere">{label}</span>
    </button>
  )
}
