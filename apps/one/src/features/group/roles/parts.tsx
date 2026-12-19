// Small pieces the Roles, Members and Permissions screens share: a role's chip and dot, the color swatches, a flag's
// switch row and the Allow / Inherit / Deny control. One component on every platform (drawn, not native widgets).
import { type OverwriteState, ROLE_COLOR_KEYS, roleHex } from "@nawah/client"
import type { Permission, Role } from "@nawah/contracts"
import { nameColor } from "@nawah/ui/theme"
import type { ReactNode } from "react"
import { t } from "../../../i18n.ts"
import { cn, Icon, type IconName, Switch } from "../../../ui/index.ts"

/** A role's color as CSS for text (readable on both schemes), or the muted ink for the default. */
export const roleInk = (role: Pick<Role, "color">) => {
  const hex = roleHex(role.color)
  return hex ? nameColor(hex) : "var(--muted)"
}

/** A role's color as a fill (the swatch itself), or the rule color for the default. */
export const roleFill = (role: Pick<Role, "color">) => roleHex(role.color) ?? "var(--rule-strong)"

export const RoleDot = ({ role, size = 10 }: { role: Pick<Role, "color">; size?: number }) => (
  <span
    aria-hidden="true"
    className="inline-block shrink-0 rounded-full"
    style={{ width: size, height: size, background: roleFill(role) }}
  />
)

/** A role on a member's row: dot and name, with an × to take it away when `onRemove`. */
export const RoleChip = ({ role, onRemove }: { role: Role; onRemove?: (() => void) | undefined }) => (
  <span className="inline-flex h-6 max-w-40 items-center gap-1.5 rounded-full border border-[var(--rule)] bg-[var(--bg)] ps-2 pe-2 text-xs font-medium text-[var(--ink-2)]">
    <RoleDot role={role} size={8} />
    <span dir="auto" className="min-w-0 truncate">
      {role.name}
    </span>
    {onRemove ? (
      <button
        type="button"
        aria-label={t("perm.removeRole", { name: role.name })}
        onClick={onRemove}
        className="-me-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
      >
        <Icon name="close" size={11} />
      </button>
    ) : null}
  </span>
)

/** The default and the theme accents, as round swatches; the picked one ringed. */
export const ColorSwatches = ({
  value,
  onPick,
  disabled,
}: {
  value: string | null
  onPick: (key: string | null) => void
  disabled?: boolean
}) => (
  <div role="radiogroup" aria-label={t("perm.color")} className="flex flex-wrap items-center gap-2">
    {[null, ...ROLE_COLOR_KEYS].map((key) => {
      const on = value === key || (key === null && roleHex(value) === null)
      return (
        <button
          key={key ?? "default"}
          type="button"
          role="radio"
          aria-checked={on}
          aria-label={key ? t(`perm.color.${key}`) : t("perm.colorDefault")}
          disabled={disabled}
          onClick={() => onPick(key)}
          className={cn(
            "inline-flex h-7 w-7 items-center justify-center rounded-full transition-[box-shadow,transform] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95 disabled:opacity-50",
            on && "ring-2 ring-[var(--ink)] ring-offset-2 ring-offset-[var(--bg)]",
          )}
          style={{ background: key ? roleHex(key)! : "var(--rule-strong)" }}
        >
          {on ? <Icon name="check" size={14} className="text-white" /> : null}
        </button>
      )
    })}
  </div>
)

/** A setting with a switch at the end: a label over a one-line description. */
export const SwitchRow = ({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string
  hint?: string | undefined
  checked: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
}) => (
  <li className="flex min-h-12 items-center gap-3 px-3.5 py-2.5 text-sm">
    <span className="min-w-0 flex-1">
      <span className="block font-medium">{label}</span>
      {hint ? <span className="block text-xs leading-snug text-[var(--muted)]">{hint}</span> : null}
    </span>
    <Switch label={label} checked={checked} onCheckedChange={onChange} disabled={disabled === true} />
  </li>
)

export const flagLabel = (flag: Permission) => t(`perm.flag.${flag}`)
export const flagHint = (flag: Permission) => t(`perm.hint.${flag}`)

const STATES: ReadonlyArray<{ state: OverwriteState; icon: IconName; word: () => string; on: string }> = [
  { state: "deny", icon: "close", word: () => t("perm.deny"), on: "bg-[var(--danger)] text-white" },
  { state: "inherit", icon: "minus", word: () => t("perm.inherit"), on: "bg-[var(--bg)] text-[var(--ink)] shadow-xs" },
  { state: "allow", icon: "check", word: () => t("perm.allow"), on: "bg-[var(--ok)] text-white" },
]

/** Discord's three-way control: Deny ×, Inherit –, Allow ✓, as one segmented radio group. */
export const TriState = ({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string
  value: OverwriteState
  onChange: (s: OverwriteState) => void
  disabled?: boolean
}) => (
  <div
    role="radiogroup"
    aria-label={label}
    className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--surface-2)] p-0.5"
  >
    {STATES.map((x) => {
      const on = x.state === value
      return (
        <button
          key={x.state}
          type="button"
          role="radio"
          aria-checked={on}
          aria-label={x.word()}
          disabled={disabled}
          onClick={() => onChange(x.state)}
          className={cn(
            "inline-flex h-7 w-8 items-center justify-center rounded-md transition-[background-color,color] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-50",
            on ? x.on : "text-[var(--muted)] hover:text-[var(--ink)]",
          )}
        >
          <Icon name={x.icon} size={14} />
        </button>
      )
    })}
  </div>
)

/** A small muted line, for empty states and hints. */
export const Muted = ({ children }: { children: ReactNode }) => (
  <p role="status" className="px-1 text-sm text-[var(--muted)]">
    {children}
  </p>
)
