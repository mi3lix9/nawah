// Native: one/ui's Select only takes focus on Android (3.11.1), so the options open as a Menu (the kit's drawn card
// on Android, the platform's menu on iOS) under a trigger drawn like the web's (./Select.tsx). Same props.
import { cn } from "./cn.ts"
import { Icon } from "./Icon.tsx"
import { Menu } from "./Menu"
import type { SelectOption } from "./Select.tsx"

export type { SelectOption } from "./Select.tsx"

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
  const current = options.find((o) => o.value === value)
  return (
    <div className="flex flex-col gap-1.5 text-sm font-medium">
      <span>{label}</span>
      <Menu
        label={label}
        align="start"
        items={options.map((o) => ({
          value: o.value,
          label: o.label,
          checked: o.value === value,
        }))}
        onPick={onPick}
        trigger={
          <button
            type="button"
            aria-label={`${label}: ${current?.label ?? ""}`}
            className={cn(
              "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-[var(--rule)] bg-transparent px-3 text-start text-sm font-normal text-[var(--ink)] shadow-xs",
              field && "h-10 border-[var(--rule-strong)] bg-[var(--bg)] text-[15px] font-medium shadow-none",
            )}
          >
            <span className="min-w-0 truncate">{current?.label ?? ""}</span>
            <span className="flex shrink-0 text-[var(--muted)]">
              <Icon name="chevronDown" size={16} />
            </span>
          </button>
        }
      />
    </div>
  )
}
