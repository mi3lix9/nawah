import { useRef, useState } from "react"
import { cn } from "./cn.ts"
import { Icon } from "./Icon.tsx"
import { MenuSurface } from "./Menu.tsx"
import { own } from "./own.tsx"
import { press } from "./press.ts"

export interface SelectOption {
  readonly value: string
  readonly label: string
}

/** One of many behind one button; the choices open as a menu. `field` is the older, taller look: they are one now. */
export function Select({
  label,
  value,
  options,
  onPick,
}: {
  label: string
  value: string
  options: ReadonlyArray<SelectOption>
  onPick: (value: string) => void
  field?: boolean
}) {
  const el = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<false | "press" | "key">(false)
  const current = options.find((o) => o.value === value)?.label ?? ""
  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden="true" className="px-1 text-sub font-semibold text-ink">
        {own(label)}
      </span>
      <button
        ref={el}
        type="button"
        aria-label={`${label}: ${current}`}
        aria-haspopup="menu"
        aria-expanded={open !== false}
        className={cn(
          "flex min-h-12 w-full items-center justify-between gap-2 rounded-control border border-control bg-bubble px-4 text-start text-body text-ink",
          press,
        )}
        onClick={(e) => setOpen((e as unknown as { detail: number }).detail === 0 ? "key" : "press")}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
          e.preventDefault()
          setOpen("key")
        }}
      >
        <span className="min-w-0 flex-1 truncate">{own(current)}</span>
        <Icon name="chevronDown" size={18} className="text-muted" />
      </button>
      <MenuSurface
        label={label}
        items={options.map((o) => ({ ...o, checked: o.value === value }))}
        onPick={onPick}
        open={open !== false}
        onClose={() => setOpen(false)}
        anchor={el}
        align="start"
        byKey={open === "key"}
      />
    </div>
  )
}
