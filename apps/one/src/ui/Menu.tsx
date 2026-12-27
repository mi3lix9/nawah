import { dirOf, locale } from "@nawah/ui/i18n"
import { router } from "one"
import type { PartElementProps } from "one/jsx"
import { cloneElement, type ReactElement, type ReactNode, useEffect, useRef, useState } from "react"
import { haptic } from "../motion/index.ts"
import { cn } from "./cn.ts"
import { Icon, type IconName } from "./Icon.tsx"
import { menuKey } from "./menuKeys.ts"
import { useMobile } from "../app/layout.ts"
import { pressRow, ringInside } from "./press.ts"
import { Surface } from "./Surface.tsx"
import { showItem } from "./showItem" // no extension: the platform file wins
import { word } from "./words.ts"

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
  /** One key, shown at the end with a pointer; it runs the item while the menu is open. */
  readonly shortcut?: string
  /** A submenu ("Mute ›"): it opens in the menu's place, with a Back row. */
  readonly children?: ReadonlyArray<MenuItem>
}

/** A floating surface's look, for what draws its own. */
export const frosted = "border border-rule bg-bg shadow-(--shadow)"

/** An open menu: a bottom sheet with one pane, else beside `anchor`. Menu, ContextMenu and Select are its openers. */
export function MenuSurface({
  label,
  items,
  open,
  anchor,
  side,
  align,
  onPick,
  onClose,
  byKey = false,
  still,
  opener,
  lift,
  onLanded,
  onGone,
  above,
  header,
}: {
  label: string
  items: ReadonlyArray<MenuItem>
  open: boolean
  anchor: unknown
  side?: "top" | "bottom"
  align?: "start" | "center" | "end"
  onPick: (value: string) => void
  onClose: () => void
  /** Opened from the keyboard: the first (or the picked) item has the focus. */
  byKey?: boolean
  opener?: unknown
  lift?: ReactNode
  onLanded?: () => void
  onGone?: () => void
  /** While true a press picks nothing. */
  still?: () => boolean
  /** Over the items: the reactions of a message. */
  above?: ReactNode
  /** Between those and the items. */
  header?: ReactNode
}) {
  const wide = !useMobile()
  const [sub, setSub] = useState<string | null>(null)
  /** Opened from the keyboard, the focus lands here; else on the menu itself, with no ring to explain. */
  const first = byKey
    ? Math.max(
        0,
        items.findIndex((i) => i.checked),
      )
    : -1
  const parent = items.find((i) => i.value === sub && i.children) ?? null
  const list = parent?.children ?? items
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const focus = (i: number) => refs.current[i]?.focus?.()

  useEffect(() => {
    if (!open) return
    setSub(null)
    haptic("select")
  }, [open])

  // A long list of choices (the times of a day) opens at the picked one, once the menu has its height.
  useEffect(() => {
    const at = open ? items.findIndex((i) => i.checked) : -1
    if (at > 0) requestAnimationFrame(() => showItem(refs.current[at]))
  }, [open])

  const into = (i: MenuItem) => {
    setSub(i.value)
    setTimeout(() => focus(0))
  }
  const out = () => {
    const at = items.findIndex((i) => i.value === sub)
    setSub(null)
    setTimeout(() => focus(at))
  }
  const run = (i: MenuItem) => {
    if (still?.()) return
    if (i.children) return into(i)
    onClose()
    if (i.href === undefined) onPick(i.value)
    else router.push(i.href as never)
  }

  return (
    <Surface
      open={open}
      onClose={onClose}
      label={label}
      anchor={anchor}
      opener={opener}
      lift={lift}
      onLanded={onLanded}
      onGone={onGone}
      side={side}
      align={align}
      sizeKey={`${sub ?? ""}:${list.length}:${above == null}`}
      className={wide && above == null && header == null ? "w-75" : undefined}
      onKeyDown={(e) => {
        const t = (e as unknown as { target: { tagName?: string } }).target
        if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") return
        const k = e as typeof e & { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }
        if (k.ctrlKey || k.metaKey || k.altKey) return
        const at = refs.current.findIndex((el) => el !== null && el === (t as unknown))
        const move = menuKey(e.key, list, at, dirOf(locale()) === "rtl", parent !== null)
        if (!move) return
        e.preventDefault()
        if (move._tag === "Out") out()
        else if (move._tag === "Focus") focus(move.index)
        else run(list[move.index]!)
      }}
    >
      <div className="flex shrink-0 flex-col p-2">
        {above}
        {header}
        {list.length === 0 ? null : (
          <div
            role="menu"
            aria-label={parent?.label ?? label}
            tabIndex={-1}
            className="flex flex-col outline-none"
            {...(first < 0 ? { "data-autofocus": "" } : {})}
          >
            {parent ? (
              <>
                <button
                  type="button"
                  className={cn(itemClass(wide), "font-semibold")}
                  aria-label={`${word("back")}: ${parent.label}`}
                  role="menuitem"
                  onClick={out}
                >
                  <Icon name="back" size={20} className="text-ink-2" />
                  <span className="min-w-0 flex-1 wrap-anywhere">{parent.label}</span>
                </button>
                <Rule />
              </>
            ) : null}
            {list.map((i, n) => [
              i.separated && n > 0 ? <Rule key={`${i.value}-rule`} /> : null,
              i.heading ? (
                <div
                  key={`${i.value}-heading`}
                  role="presentation"
                  className="px-3 pt-3 pb-1 text-meta font-semibold text-muted"
                >
                  {i.heading}
                </div>
              ) : null,
              <button
                key={i.value}
                ref={(el: HTMLButtonElement | null) => {
                  refs.current[n] = el
                }}
                {...(n === first && !parent ? { "data-autofocus": "" } : {})}
                type="button"
                role={i.checked === undefined ? "menuitem" : "menuitemradio"}
                {...(i.checked === undefined ? {} : { "aria-checked": i.checked })}
                {...(i.children ? { "aria-haspopup": "menu" as const } : {})}
                {...(i.shortcut && wide ? { "aria-keyshortcuts": i.shortcut } : {})}
                className={cn(itemClass(wide), i.danger && "text-danger")}
                onClick={() => run(i)}
              >
                {i.icon ? <Icon name={i.icon} size={22} className={i.danger ? "text-danger" : "text-ink-2"} /> : null}
                <span className="min-w-0 flex-1 wrap-anywhere">{i.label}</span>
                {i.checked ? <Icon name="check" size={20} className="text-accent-text" /> : null}
                {i.shortcut && wide ? (
                  <span aria-hidden="true" className="shrink-0 text-tiny text-muted">
                    {i.shortcut}
                  </span>
                ) : null}
                {i.children ? <Icon name="chevronRight" size={18} className="text-muted rtl:-scale-x-100" /> : null}
              </button>,
            ])}
          </div>
        )}
      </div>
    </Surface>
  )
}

const Rule = () => <div role="separator" className="mx-3 my-1 h-px shrink-0 bg-glass-border" />

const itemClass = (wide: boolean) =>
  cn(
    "flex w-full shrink-0 items-center gap-3 rounded-control px-3 py-1.5 text-start text-body text-ink",
    wide ? "min-h-hit" : "min-h-12.5",
    pressRow,
    ringInside,
  )

/** A button that opens a menu. */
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
  const el = useRef<unknown>(null)
  const [own, setOwn] = useState(false)
  const [byKey, setByKey] = useState(false)
  const shown = open ?? own
  const set = (next: boolean) => {
    setOwn(next)
    onOpenChange?.(next)
  }
  return (
    <>
      {opener(trigger, el, shown, "menu", (e) => {
        setByKey(e.detail === 0)
        set(!shown)
      })}
      <MenuSurface
        label={label}
        items={items}
        onPick={onPick}
        open={shown}
        onClose={() => set(false)}
        anchor={el}
        side={side === "top" ? "top" : "bottom"}
        align={align}
        byKey={byKey}
      />
    </>
  )
}

/** The trigger with what an opener needs: a ref (it keeps its own), the state, the press (after its own). */
export const opener = (
  trigger: ReactElement<PartElementProps>,
  el: { current: unknown },
  open: boolean,
  popup: "menu" | "dialog",
  onPress: (e: { detail: number }) => void,
) => {
  const was = trigger.props as {
    ref?: ((el: unknown) => unknown) | { current: unknown } | null
    onClick?: (e: unknown) => void
  }
  return cloneElement(trigger, {
    "aria-haspopup": popup,
    "aria-expanded": open,
    ref: (node: unknown) => {
      el.current = node
      if (typeof was.ref === "function") was.ref(node)
      else if (was.ref) was.ref.current = node
    },
    onClick: (e: { detail: number }) => {
      was.onClick?.(e)
      onPress(e)
    },
  } as never)
}
