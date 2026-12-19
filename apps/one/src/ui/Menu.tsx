import type { PartElementProps } from "one/jsx"
import { router } from "one"
import { Menu as OneMenu } from "one/ui"
import type { ReactElement, ReactNode } from "react"
import { cn } from "./cn.ts"
import { Icon, type IconName } from "./Icon.tsx"

export interface MenuItem {
  readonly value: string
  readonly label: string
  readonly icon?: IconName
  readonly danger?: boolean
  /** A link item: following it is the action. */
  readonly href?: string
  /** A rule above it, starting a new group. */
  readonly separated?: boolean
  /** A small muted heading above it (after the rule), naming the items that follow ("Move to Section"). */
  readonly heading?: string
  /** The picked one of a choice (Select, filters, "Add to folder"): a check at the end. */
  readonly checked?: boolean
  /** A submenu ("Mute ›"): its items open beside it (web), or in its place with a Back row (Android). */
  readonly children?: ReadonlyArray<MenuItem>
}

/** A frosted surface, like Telegram's menus: the chat shows through, blurred. */
export const frosted =
  "border border-[var(--rule)] bg-[color-mix(in_srgb,var(--bg)_80%,transparent)] shadow-[var(--shadow)] backdrop-blur-xl backdrop-saturate-150"

export const menuPopupClass = cn(
  "z-50 max-h-[var(--available-height)] min-w-52 overflow-y-auto rounded-xl p-1 text-sm text-[var(--ink)] outline-none",
  frosted,
)

const itemClass = (i: MenuItem) =>
  cn(
    "flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 outline-none select-none data-[highlighted]:bg-[var(--hover)] [&_svg]:text-[var(--muted)]",
    i.danger === true && "text-[var(--danger)] [&_svg]:text-[var(--danger)]",
  )

const itemIcon = (i: MenuItem) =>
  i.icon ? (
    <OneMenu.ItemIcon className="flex">
      <Icon name={i.icon} size={16} />
    </OneMenu.ItemIcon>
  ) : null

/** The items of a Menu or ContextMenu (the parts are the same). */
export function menuItems(items: ReadonlyArray<MenuItem>, onPick: (value: string) => void): ReactNode {
  return items.map((i) => [
    i.separated ? <OneMenu.Separator key={`${i.value}-sep`} className="-mx-1 my-1 h-px bg-[var(--rule)]" /> : null,
    i.heading ? (
      <div
        key={`${i.value}-head`}
        role="presentation"
        className="px-2 pt-1 pb-1 text-xs font-medium text-[var(--muted)]"
      >
        {i.heading}
      </div>
    ) : null,
    i.children ? (
      <OneMenu.SubmenuRoot key={i.value}>
        <OneMenu.SubmenuTrigger label={i.label} className={itemClass(i)}>
          {itemIcon(i)}
          <span className="min-w-0 flex-1 truncate">{i.label}</span>
          <Icon name="chevronRight" size={14} className="rtl:-scale-x-100" />
        </OneMenu.SubmenuTrigger>
        <OneMenu.Popup aria-label={i.label} className={menuPopupClass}>
          {menuItems(i.children, onPick)}
        </OneMenu.Popup>
      </OneMenu.SubmenuRoot>
    ) : (
      <OneMenu.Item
        key={i.value}
        label={i.label}
        destructive={i.danger === true}
        className={itemClass(i)}
        onClick={() => (i.href === undefined ? onPick(i.value) : router.push(i.href as never))}
      >
        {itemIcon(i)}
        <span className="min-w-0 flex-1 truncate">{i.label}</span>
        {i.checked ? <Icon name="check" size={15} className="text-[var(--accent)]!" /> : null}
      </OneMenu.Item>
    ),
  ])
}

/** shadcn's DropdownMenu: `trigger` is the element that opens it (an IconButton, a Button). */
export function Menu({
  label,
  items,
  onPick,
  trigger,
  side = "bottom",
  align = "end",
  open,
  onOpenChange,
}: {
  label: string
  items: ReadonlyArray<MenuItem>
  onPick: (value: string) => void
  trigger: ReactElement<PartElementProps>
  side?: "top" | "bottom" | "inline-start" | "inline-end"
  align?: "start" | "center" | "end"
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  return (
    <OneMenu.Root
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange ? { onOpenChange: (o: boolean) => onOpenChange(o) } : {})}
    >
      <OneMenu.Trigger render={trigger} />
      <OneMenu.Popup aria-label={label} side={side} align={align} sideOffset={4} className={menuPopupClass}>
        {menuItems(items, onPick)}
      </OneMenu.Popup>
    </OneMenu.Root>
  )
}
