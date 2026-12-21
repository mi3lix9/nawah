import { ContextMenu as OneContextMenu } from "one/ui"
import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { menuItems, menuPopupClass, type MenuItem } from "./Menu.tsx"

export type ContextMenuItem = MenuItem

/**
 * shadcn's ContextMenu: a right click (web) or a long press (native) on `children` opens it at the press.
 * `header` adds content above the items inside the card, `above` floats over it (Telegram's reaction bar); both are
 * web-only, native menus draw items alone.
 */
export function ContextMenu({
  label,
  items,
  onPick,
  open,
  onOpenChange,
  header,
  above,
  className,
  children,
}: {
  /** Android: the pressed content lifts over the blurred screen (ContextMenu.android.tsx); the web ignores it. */
  lift?: boolean
  label: string
  items: ReadonlyArray<ContextMenuItem>
  onPick: (value: string) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  header?: ReactNode
  above?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <OneContextMenu.Root
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange ? { onOpenChange: (o: boolean) => onOpenChange(o) } : {})}
    >
      <OneContextMenu.Trigger className={className}>{children}</OneContextMenu.Trigger>
      <OneContextMenu.Popup aria-label={label} className={cn(menuPopupClass, above != null && "overflow-visible!")}>
        {above}
        {header}
        {menuItems(items, onPick)}
      </OneContextMenu.Popup>
    </OneContextMenu.Root>
  )
}
