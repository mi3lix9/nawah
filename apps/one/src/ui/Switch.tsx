import { haptic } from "../motion/index.ts"
import { cn } from "./cn.ts"
import { ringInside } from "./press.ts"

const slide = "transition-[transform,background-color] duration-(--spring-snappy-time) ease-(--spring-snappy)"

/** The drawing alone: a row that is a switch shows it, and is the control itself. */
export function SwitchMark({ on, tone = "ok" }: { on: boolean; tone?: "ok" | "danger" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex h-7.5 w-12.5 shrink-0 items-center rounded-pill p-0.75",
        slide,
        on ? (tone === "danger" ? "bg-(--dnd)" : "bg-(--ok)") : "bg-(--control)",
      )}
    >
      <span
        className={cn(
          "block h-6 w-6 rounded-pill bg-(--on-color)",
          slide,
          on ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0",
        )}
      />
    </span>
  )
}

/** A switch on its own. In a settings list use `Row` with `on`: the whole row is then the target. */
export function Switch({
  checked,
  onCheckedChange,
  label,
  tone = "accent",
  disabled,
}: {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  label: string
  tone?: "accent" | "danger"
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled === true}
      className={cn("inline-flex min-h-hit shrink-0 items-center rounded-pill disabled:opacity-50", ringInside)}
      onClick={() => {
        haptic("select")
        onCheckedChange(!checked)
      }}
    >
      <SwitchMark on={checked} tone={tone === "danger" ? "danger" : "ok"} />
    </button>
  )
}
