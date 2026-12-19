// Android: the web's menu card (./Menu.tsx) drawn in the app's overlay, not the platform's popup menu. Same props.
import type { PartElementProps } from "one/jsx"
import { router } from "one"
import { cloneElement, type ReactElement, type ReactNode, useRef, useState } from "react"
import { cn } from "./cn.ts"
import { type Anchor, anchorOf, Floating } from "./Floating.android.tsx"
import { Icon } from "./Icon.tsx"
import type { MenuItem } from "./Menu.tsx"

export { menuItems, menuPopupClass, type MenuItem } from "./Menu.tsx"

/** Android has no backdrop blur, so the web's see-through surface would show the screen through: solid here. */
export const frosted = "border border-[var(--rule)] bg-[var(--bg)] shadow-[var(--shadow)]"

/** The card: rounded, frosted, scrolls when long. */
export const drawnCard = cn("min-w-56 overflow-y-auto rounded-2xl p-1.5 text-[15px] text-[var(--ink)]", frosted)

/** The rows of a drawn menu: icon, label, a check on the picked one; red for danger; rules between groups. A submenu
 *  opens in the card's place, with a Back row on top. */
export function drawnItems(
  items: ReadonlyArray<MenuItem>,
  onPick: (value: string) => void,
  close: () => void,
): ReactNode {
  return <DrawnItems items={items} onPick={onPick} close={close} />
}

function DrawnItems({
  items,
  onPick,
  close,
}: {
  items: ReadonlyArray<MenuItem>
  onPick: (value: string) => void
  close: () => void
}) {
  const [sub, setSub] = useState<MenuItem | null>(null)
  if (sub?.children)
    return (
      <>
        <button
          type="button"
          className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-start font-medium active:bg-[var(--hover)]"
          onClick={() => setSub(null)}
        >
          <span className="flex text-[var(--muted)] rtl:-scale-x-100">
            <Icon name="back" size={18} />
          </span>
          <span className="min-w-0 flex-1 truncate">{sub.label}</span>
        </button>
        <div className="-mx-1.5 my-1 h-px bg-[var(--rule)]" />
        {rows(sub.children, onPick, close, setSub)}
      </>
    )
  return <>{rows(items, onPick, close, setSub)}</>
}

function rows(
  items: ReadonlyArray<MenuItem>,
  onPick: (value: string) => void,
  close: () => void,
  open: (i: MenuItem) => void,
): ReactNode {
  return items.map((i) => [
    i.separated ? <div key={`${i.value}-sep`} className="-mx-1.5 my-1 h-px bg-[var(--rule)]" /> : null,
    i.heading ? (
      <div key={`${i.value}-head`} className="px-3 pt-1.5 pb-1 text-xs font-medium text-[var(--muted)]">
        {i.heading}
      </div>
    ) : null,
    <button
      key={i.value}
      type="button"
      role={i.checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={i.checked}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-start active:bg-[var(--hover)]",
        i.danger === true ? "text-[var(--danger)]" : "text-[var(--ink)]",
      )}
      onClick={() => {
        if (i.children) return open(i)
        close()
        if (i.href === undefined) onPick(i.value)
        else router.push(i.href as never)
      }}
    >
      {i.icon ? (
        <span className={cn("flex", i.danger === true ? "text-[var(--danger)]" : "text-[var(--muted)]")}>
          <Icon name={i.icon} size={18} />
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{i.label}</span>
      {i.checked ? (
        <span className="flex text-[var(--accent)]">
          <Icon name="check" size={17} />
        </span>
      ) : null}
      {i.children ? (
        <span className="flex text-[var(--muted)] rtl:-scale-x-100">
          <Icon name="chevronRight" size={16} />
        </span>
      ) : null}
    </button>,
  ])
}

export function Menu({
  label,
  items,
  onPick,
  trigger,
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
  const ref = useRef<unknown>(null)
  const [at, setAt] = useState<Anchor | null>(null)
  const set = (next: Anchor | null) => {
    setAt(next)
    onOpenChange?.(next !== null)
  }
  const close = () => set(null)
  const shown = open ?? at !== null
  return (
    <>
      {cloneElement(trigger, { ref, onClick: () => set(anchorOf(ref.current)) } as never)}
      {shown ? (
        <Floating at={at ?? anchorOf(ref.current)} onClose={close}>
          {/* At least as wide as its trigger (a Select's field). */}
          <div
            role="menu"
            aria-label={label}
            className={drawnCard}
            style={{ minWidth: (at ?? anchorOf(ref.current)).w }}
          >
            {drawnItems(items, onPick, close)}
          </div>
        </Floating>
      ) : null}
    </>
  )
}
