import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Checkbox as KitCheckbox, Menu as KitMenu, Select as KitSelect } from "effect/ui/kit"
import { Icon, type IconName } from "./Icon.ts"
import { tUi } from "./messages.ts"
import { type Dot, dotLabel, initials } from "./names.ts"

const dotColor: Record<Dot, string> = {
  online: "var(--ok)",
  away: "var(--away)",
  dnd: "var(--dnd)",
  offline: "var(--offline)",
  idle: "var(--ok)",
  working: "var(--accent)",
  "needs-you": "var(--warn)",
  off: "var(--offline)",
}

export const StatusDot = <M>(h: Html.H<M>, dot: Dot, size = 10) =>
  h.span
    .class("inline-block rounded-full ring-2 ring-[var(--bg)]", dot === "working" && "animate-pulse")
    .style({ width: `${size}px`, height: `${size}px`, background: dotColor[dot] })
    .attrs({ role: "img", "aria-label": dotLabel(dot) })

export interface AvatarOptions {
  readonly name: string
  readonly color: string
  /** round for people and Bots, a rounded square for Groups. */
  readonly shape?: "round" | "square"
  readonly size?: number
  readonly dot?: Dot | null
  readonly bot?: boolean
  /** Bot header: the avatar's ring is the state (avatar-as-status). */
  readonly ring?: Dot | null
  readonly emoji?: string | null
  /** An image URL shown instead of the initials; `alt` names it (decorative without). */
  readonly photo?: string | null
  readonly alt?: string
}

export const Avatar = <M>(h: Html.H<M>, o: AvatarOptions) => {
  const size = o.size ?? 40
  const radius = o.shape === "square" ? `${Math.round(size * 0.28)}px` : "9999px"
  return h.span
    .class("relative inline-flex shrink-0")
    .style({ width: `${size}px`, height: `${size}px` })
    .attr("aria-hidden", o.photo && o.alt ? undefined : "true")
    .children(
      o.photo
        ? h.img
            .attrs({ src: o.photo, alt: o.alt ?? "", width: String(size), height: String(size) })
            .class("h-full w-full object-cover")
            .style({
              borderRadius: radius,
              boxShadow: o.ring ? `0 0 0 2px var(--bg), 0 0 0 4px ${dotColor[o.ring]}` : undefined,
            })
        : h.span
            .class("flex h-full w-full items-center justify-center font-semibold text-white select-none")
            .style({
              borderRadius: radius,
              background: o.color,
              fontSize: `${Math.round(size * (o.emoji ? 0.5 : 0.38))}px`,
              boxShadow: o.ring ? `0 0 0 2px var(--bg), 0 0 0 4px ${dotColor[o.ring]}` : undefined,
            })
            .children(o.emoji ?? (o.bot ? Icon(h, "bot", Math.round(size * 0.5)) : initials(o.name))),
      o.dot
        ? h.span
            .class("absolute")
            .style({ insetInlineEnd: "-1px", bottom: "-1px" })
            .children(StatusDot(h, o.dot, Math.max(9, Math.round(size * 0.27))))
        : null,
    )
}

export const BotBadge = <M>(h: Html.H<M>) =>
  h.span
    .class(
      "inline-flex items-center gap-0.5 rounded-md bg-[var(--bot-soft)] px-1.5 py-px text-[10px] font-semibold tracking-wide text-[var(--bot)]",
    )
    .children(Icon(h, "bot", 11), tUi("badge.bot"))

/** A count pill. `tone: "mention"` is the @ marker. */
export const Badge = <M>(
  h: Html.H<M>,
  o: { readonly count?: number; readonly tone?: "accent" | "muted" | "mention"; readonly label: string },
) =>
  h.span
    .class(
      "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold",
      o.tone === "muted"
        ? "bg-[var(--rule-strong)] text-[var(--ink-2)]"
        : "bg-[var(--accent)] text-[var(--accent-ink)]",
    )
    .attr("aria-label", o.label)
    .children(o.tone === "mention" ? "@" : String(o.count ?? ""))

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "warn"

const variants: Record<ButtonVariant, string> = {
  // One primary everywhere: the theme accent. Disabled is the same at half opacity (the base class), never a grey.
  primary: "bg-[var(--accent)] text-[var(--accent-ink)] shadow-xs hover:opacity-90",
  secondary: "border border-[var(--rule)] bg-[var(--bg)] text-[var(--ink)] shadow-xs hover:bg-[var(--hover)]",
  ghost: "text-[var(--ink-2)] hover:bg-[var(--hover)]",
  danger: "border border-[var(--rule)] text-[var(--danger)] shadow-xs hover:bg-[var(--danger-soft)]",
  warn: "bg-[var(--warn)] text-[var(--warn-ink)] hover:opacity-90",
}

/** A variant's color classes. */
export const buttonClass = (variant: ButtonVariant) => variants[variant]

export const Button = <M>(h: Html.H<M>, variant: ButtonVariant = "secondary") =>
  h.button
    .attr("type", "button")
    .class(
      "inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-4 text-sm font-medium whitespace-nowrap transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50",
      variants[variant],
    )

export const IconButton = <M>(
  h: Html.H<M>,
  o: { readonly label: string; readonly icon: IconName; readonly size?: number },
) =>
  h.button
    .attr("type", "button")
    .attrs({ "aria-label": o.label, title: o.label })
    .class(
      "inline-flex h-9 w-9 items-center justify-center rounded-md text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)]",
    )
    .children(Icon(h, o.icon, o.size ?? 20))

/**
 * A modal sheet: centered card on desktop; on mobile a bottom sheet, or a full screen with `full`. `open` comes from the
 * Model. Escape and a click on the backdrop (`closedby="any"`) both arrive as `cancel`.
 */
export const Sheet = <M>(
  h: Html.H<M>,
  o: { readonly label: string; readonly open: boolean; readonly onCancel: M; readonly full?: boolean },
) =>
  h.dialog
    .attrs({ "aria-label": o.label, closedby: "any" })
    .modal(o.open)
    .on("cancel", o.onCancel)
    .class(
      "m-auto w-[min(560px,calc(100vw-24px))] max-h-[85vh] overflow-auto rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-0 text-[var(--ink)] shadow-[var(--shadow)] backdrop:bg-black/50 backdrop:backdrop-blur-[2px] max-md:mb-0 max-md:w-full max-md:rounded-b-none",
      o.full === true &&
        "max-md:m-0 max-md:h-dvh max-md:max-h-none max-md:max-w-none max-md:rounded-none max-md:border-0 max-md:shadow-none",
    )

/** A small floating menu anchored by the caller's layout. Items are buttons with role menuitem. */
export const Menu = <M>(h: Html.H<M>, label: string) =>
  h.div
    .attrs({ role: "menu", "aria-label": label })
    .class(
      "z-30 min-w-44 overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-1 text-sm shadow-[var(--shadow)]",
    )

export const MenuItem = <M>(
  h: Html.H<M>,
  o: { readonly label: string; readonly icon?: IconName; readonly danger?: boolean },
) =>
  h.button
    .attr("type", "button")
    .attr("role", "menuitem")
    .class(
      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] [&_svg]:text-[var(--muted)]",
      o.danger === true && "text-[var(--danger)]",
    )
    .children(o.icon ? Icon(h, o.icon, 16) : null, o.label)

export const Toast = <M>(
  h: Html.H<M>,
  o: { readonly text: string; readonly onClose: M; readonly action?: { readonly label: string; readonly on: M } },
) =>
  h.div
    .attrs({ role: "status", "aria-live": "polite" })
    .class(
      "fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-[var(--ink)] px-4 py-2 text-sm text-[var(--bg)] shadow-[var(--shadow)]",
    )
    .children(
      h.span(o.text),
      o.action
        ? h.button
            .attr("type", "button")
            .class(
              "shrink-0 font-semibold whitespace-nowrap text-[var(--accent-soft-ink,var(--bg))] underline-offset-2 hover:underline",
            )
            .on("click", o.action.on)
            .children(o.action.label)
        : null,
      h.button
        .attrs({ type: "button", "aria-label": tUi("dismiss") })
        .class("opacity-70 hover:opacity-100")
        .on("click", o.onClose)
        .children(Icon(h, "close", 14)),
    )

export const classNames = Html.classNames

export interface SelectOption {
  readonly value: string
  readonly label: string
}

/**
 * shadcn's Select on Effect's headless kit `Select`: a trigger drawn like an input, a list that opens below it.
 * The kit owns the keyboard (Enter / Space / arrows open, arrows move, Enter picks, Escape closes, typeahead) and
 * the ARIA (`combobox` → `listbox` / `option`). The caller owns `open` and `value`.
 */
export const Select = <M>(
  h: Html.H<M>,
  o: {
    readonly key: string
    readonly label: string
    readonly value: string
    readonly options: ReadonlyArray<SelectOption>
    readonly open: boolean
    readonly onOpen: M
    readonly onClose: M
    readonly onPick: (value: string) => M
  },
) =>
  KitSelect(h, {
    key: o.key,
    props: { open: o.open, value: o.value, items: o.options, modal: false, alignItemWithTrigger: false, sideOffset: 4 },
    onEmit: {
      RequestedOpen: () => o.onOpen,
      RequestedClose: () => o.onClose,
      Picked: ({ value }) => o.onPick(String(value)),
      Settled: () => undefined,
    },
    view: (s) =>
      h.div.class("flex flex-col gap-1.5 text-sm font-medium").children(
        s.label(h.div).children(o.label),
        s
          .trigger(
            h.button.class(
              "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-[var(--rule)] bg-transparent px-3 text-start text-sm font-normal shadow-xs outline-none transition-[border-color,box-shadow] focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)] data-[popup-open]:border-[var(--accent)]",
            ),
          )
          .children(
            s.value(h.span.class("min-w-0 truncate")),
            s.icon(h.span.class("shrink-0 text-[var(--muted)]")).children(Icon(h, "chevronDown", 16)),
          ),
        s.positioner(h.div.class("z-50 m-0 overflow-visible border-0 bg-transparent p-0")).children(
          s
            .popup(
              h.div.class(
                "max-h-[min(320px,var(--available-height))] min-w-[var(--anchor-width)] overflow-y-auto rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-1 text-sm text-[var(--ink)] shadow-[var(--shadow)] outline-none",
              ),
            )
            .children(
              o.options.map(({ value, label }) =>
                s
                  .item({
                    element: h.div.class(
                      "relative flex cursor-default items-center rounded-md py-1.5 ps-2 pe-8 outline-none select-none data-[highlighted]:bg-[var(--hover)]",
                    ),
                    value,
                  })
                  .children(
                    s.itemText(h.div.class("min-w-0 truncate")).children(label),
                    s
                      .itemIndicator({ element: h.span.class("absolute end-2 text-[var(--ink)]"), value })
                      ?.children(Icon(h, "check", 15)),
                  ),
              ),
            ),
        ),
      ),
  })

/** shadcn's Checkbox on Effect's headless kit `Checkbox`: a 16px box, accent when ticked, with its label beside it. */
export const Checkbox = <M>(
  h: Html.H<M>,
  o: { readonly label: string; readonly checked: boolean; readonly onToggle: (checked: boolean) => M },
) =>
  KitCheckbox(h, {
    props: { checked: o.checked },
    onEmit: { Toggled: ({ checked }) => o.onToggle(checked) },
    view: (c) =>
      h.label
        .class("inline-flex cursor-pointer items-center gap-2 text-sm select-none")
        .children(
          c
            .root(
              h.button.class(
                "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-[var(--rule-strong)] shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)] data-[checked]:border-[var(--accent)] data-[checked]:bg-[var(--accent)] data-[checked]:text-[var(--accent-ink)]",
              ),
            )
            .children(c.indicator(h.span.class("flex data-[unchecked]:invisible")).children(Icon(h, "check", 12))),
          o.label,
        ),
  })

export interface ContextMenuItem {
  readonly value: string
  readonly label: string
  readonly icon?: IconName
  readonly danger?: boolean
  /** A link item: following it is the action. */
  readonly href?: string
  /** A rule above it, starting a new group. */
  readonly separated?: boolean
}

const itemClass = (i: ContextMenuItem) =>
  Html.classNames(
    "flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 outline-none select-none data-[highlighted]:bg-[var(--hover)] [&_svg]:text-[var(--muted)]",
    i.danger === true && "text-[var(--danger)] [&_svg]:text-[var(--danger)]",
  )

/** A frosted surface, like Telegram's menus: the chat shows through, blurred. */
export const frosted =
  "border border-[var(--rule)] bg-[color-mix(in_srgb,var(--bg)_80%,transparent)] shadow-[var(--shadow)] backdrop-blur-xl backdrop-saturate-150"

/** The kit menu's parts, as `ContextMenu`'s `view` gets them. */
export type MenuParts = Parameters<Parameters<typeof KitMenu>[1]["view"]>[0]

/**
 * shadcn's ContextMenu on Effect's headless kit `Menu`. A right click, a touch held for 500ms, or the Menu key
 * (Shift+F10) on a part drawn with `m.contextTrigger` opens it at the pointer; `m.trigger` draws a ⋯ button that
 * opens it too. The kit owns the keyboard, focus and placement. The caller owns `open` and draws the target in
 * `view`; `header` adds content above the items, inside the card; `above` floats in its own capsule over it.
 */
export const ContextMenu = <M>(
  h: Html.H<M>,
  o: {
    readonly key: string
    readonly label: string
    readonly open: boolean
    readonly items: ReadonlyArray<ContextMenuItem>
    /** Items drawn by `header`, for the keyboard and typeahead. */
    readonly headerItems?: ReadonlyArray<{ readonly value: string; readonly label: string }>
    readonly onOpen: M
    readonly onClose: M
    readonly onPick: (value: string) => M | undefined
    readonly header?: (m: MenuParts) => View.Input<M>
    /** Content floating above the menu's card, in its own capsule (Telegram's reaction bar). */
    readonly above?: (m: MenuParts) => View.Input<M>
    readonly view: (m: MenuParts, popup: View.Content<M>) => View.Content<M>
  },
) =>
  KitMenu(h, {
    key: o.key,
    props: {
      open: o.open,
      items: [...(o.headerItems ?? []), ...o.items.map(({ value, label }) => ({ value, label }))],
    },
    onEmit: {
      RequestedOpen: () => o.onOpen,
      RequestedClose: () => o.onClose,
      Picked: ({ value }) => o.onPick(value),
      Highlighted: () => undefined,
      RequestedQuery: () => undefined,
      Settled: () => undefined,
    },
    view: (m) =>
      o.view(
        m,
        m.positioner(h.div.class("z-50 m-0 overflow-visible border-0 bg-transparent p-0")).children(
          m
            .popup(
              h.div.attr("aria-label", o.label).class(
                "flex w-max flex-col items-start gap-2 text-sm text-[var(--ink)] outline-none",
                // Grows from where it opened (the pointer or the trigger) and shrinks back on close.
                "origin-[var(--transform-origin)] transition-[opacity,scale] duration-150 ease-out data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0",
              ),
            )
            .children(
              o.above?.(m),
              o.items.length === 0
                ? null
                : h.div
                    .class("max-h-[var(--available-height)] min-w-52 overflow-y-auto rounded-xl p-1", frosted)
                    .children(
                      o.header?.(m),
                      o.items.flatMap((i) => [
                        i.separated ? m.separator(h.div.class("-mx-1 my-1 h-px bg-[var(--rule)]")) : null,
                        (i.href === undefined
                          ? m.item({ element: h.div.class(itemClass(i)), value: i.value })
                          : m.linkItem({ element: h.a.attr("href", i.href).class(itemClass(i)), value: i.value })
                        ).children(i.icon ? Icon(h, i.icon, 16) : null, i.label),
                      ]),
                    ),
            ),
        ),
      ),
  })
