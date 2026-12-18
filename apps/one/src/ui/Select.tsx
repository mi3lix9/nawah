import { Select as OneSelect } from "one/ui"
import { cn } from "./cn.ts"
import { Icon } from "./Icon.tsx"

export interface SelectOption {
  readonly value: string
  readonly label: string
}

/** shadcn's Select: a trigger drawn like an input with its label above, a list below it. `field`: the taller form-field look (the old web's native `<select>` in Group sheets). */
export function Select({
  label,
  value,
  options,
  onPick,
  field,
}: {
  label: string
  value: string
  options: ReadonlyArray<SelectOption>
  onPick: (value: string) => void
  field?: boolean
}) {
  return (
    <OneSelect.Root items={options} value={value} onValueChange={(v) => v !== null && onPick(v)}>
      <div className="flex flex-col gap-1.5 text-sm font-medium">
        <OneSelect.Label>{label}</OneSelect.Label>
        <OneSelect.Trigger
          className={cn(
            "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-[var(--rule)] bg-transparent px-3 text-start text-sm font-normal text-[var(--ink)] shadow-xs outline-none transition-[border-color,box-shadow] focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)] data-[popup-open]:border-[var(--accent)]",
            field && "h-10 border-[var(--rule-strong)] bg-[var(--bg)] text-[15px] font-medium shadow-none",
          )}
        >
          <OneSelect.Value className="min-w-0 truncate" />
          <OneSelect.Icon className="flex shrink-0 text-[var(--muted)]">
            <Icon name="chevronDown" size={16} />
          </OneSelect.Icon>
        </OneSelect.Trigger>
      </div>
      <OneSelect.Popup
        sideOffset={4}
        alignItemWithTrigger={false}
        // `[position-try-order:normal]!`: One's inline "most-height" flips the list above whenever there's more room
        // there; the old web always opened below (and flipped only when it didn't fit).
        className="z-50 [position-try-order:normal]! max-h-[min(320px,var(--available-height))] min-w-[var(--anchor-width)] overflow-y-auto rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-1 text-sm text-[var(--ink)] shadow-[var(--shadow)] outline-none"
      >
        {options.map((o) => (
          <OneSelect.Item
            key={o.value}
            value={o.value}
            label={o.label}
            className="relative flex cursor-default items-center rounded-md py-1.5 ps-2 pe-8 outline-none select-none data-[highlighted]:bg-[var(--hover)]"
          >
            <OneSelect.ItemText className="min-w-0 truncate">{o.label}</OneSelect.ItemText>
            <OneSelect.ItemIndicator className="absolute end-2 flex text-[var(--ink)]">
              <Icon name="check" size={15} />
            </OneSelect.ItemIndicator>
          </OneSelect.Item>
        ))}
      </OneSelect.Popup>
    </OneSelect.Root>
  )
}
