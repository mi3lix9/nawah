import { Switch as OneSwitch } from "one/ui"
import { cn } from "./cn.ts"

/** shadcn's Switch: a 36×20 track, accent when on (`tone: "danger"` for Do not disturb). */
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
    <OneSwitch.Root
      aria-label={label}
      checked={checked}
      onCheckedChange={(c) => onCheckedChange(c)}
      disabled={disabled === true}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-[var(--rule-strong)] p-0.5 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)] disabled:opacity-50",
        tone === "danger" ? "data-[checked]:bg-[var(--danger)]" : "data-[checked]:bg-[var(--accent)]",
      )}
    >
      <OneSwitch.Thumb className="block h-4 w-4 rounded-full bg-white shadow-xs transition-transform data-[checked]:translate-x-4 rtl:data-[checked]:-translate-x-4" />
    </OneSwitch.Root>
  )
}
