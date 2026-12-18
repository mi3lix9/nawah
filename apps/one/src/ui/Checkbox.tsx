import { Checkbox as OneCheckbox } from "one/ui"
import { Icon } from "./Icon.tsx"

/** shadcn's Checkbox: a 16px box, accent when ticked, with its label beside it. */
export function Checkbox({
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
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--ink)] select-none">
      <OneCheckbox.Root
        checked={checked}
        onCheckedChange={(c) => onToggle(c)}
        disabled={disabled === true}
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-[var(--rule-strong)] shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)] disabled:opacity-50 data-[checked]:border-[var(--accent)] data-[checked]:bg-[var(--accent)] data-[checked]:text-[var(--accent-ink)]"
      >
        <OneCheckbox.Indicator className="flex">
          <Icon name="check" size={12} />
        </OneCheckbox.Indicator>
      </OneCheckbox.Root>
      {label}
    </label>
  )
}
