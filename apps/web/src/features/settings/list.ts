import { Icon, type IconName } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { Message } from "../../app/messages.ts"

type H = Html.H<Message>

/** A shadcn card: small heading, bordered rows, an optional hint under it. Shared by My settings and Group settings. */
export const SettingsGroup = (
  h: H,
  o: {
    readonly title?: string | undefined
    readonly label?: string | undefined
    readonly key?: string | undefined
    readonly hint?: string | undefined
    readonly action?: View.Input<Message>
  },
  ...rows: ReadonlyArray<View.Input<Message>>
) =>
  h.section
    .key(o.key ?? o.label ?? o.title ?? "")
    .attr("aria-label", o.label ?? o.title)
    .children(
      o.title
        ? h.div
            .class("flex items-center gap-2 px-1 pb-2")
            .children(
              h.h3
                .attr("dir", "auto")
                .class("min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--muted)]")
                .children(o.title),
              o.action ?? null,
            )
        : null,
      h.ul.class("overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--bg)] shadow-xs").children(...rows),
      o.hint ? h.p.class("px-1 pt-2 text-xs leading-relaxed text-[var(--muted)]").children(o.hint) : null,
    )

/** A white icon on a colored rounded square, like Telegram's settings list. */
export const Tile = (h: H, icon: IconName, color: string, size = 28) =>
  h.span
    .attr("aria-hidden", "true")
    .class("flex shrink-0 items-center justify-center rounded-lg text-white")
    .style({ background: color, width: `${size}px`, height: `${size}px` })
    .children(Icon(h, icon, Math.round(size * 0.57)))

export interface RowOptions {
  readonly key: string
  readonly label: View.Input<Message>
  /** An icon in a soft tile (or a colored one with `tile`), or any leading view (an avatar). */
  readonly icon?: IconName
  readonly tile?: string
  readonly lead?: View.Input<Message>
  readonly sub?: View.Input<Message>
  readonly trailing?: View.Input<Message>
  readonly href?: string
  readonly onClick?: Message
  readonly current?: boolean
  readonly tone?: "accent" | "danger"
  readonly ariaLabel?: string
  /** Shows a ›: on phones only, or always (a row that opens a dialog). */
  readonly chevron?: boolean | "always"
}

/** One row: lead, label over an optional sub line, trailing. A link with `href`, a button with `onClick`, plain otherwise. */
export const SettingsRow = (h: H, o: RowOptions) => {
  const cls = [
    "flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-start text-sm transition-colors",
    (o.href || o.onClick) && "hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none",
    o.current && "md:bg-[var(--hover)] md:font-medium",
    o.tone === "accent" && "text-[var(--accent)]",
    o.tone === "danger" && "text-[var(--danger)]",
  ]
  const lead =
    o.lead ??
    (o.icon && o.tile
      ? Tile(h, o.icon, o.tile)
      : o.icon
        ? h.span
            .class(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
              o.tone ? "bg-[color-mix(in_srgb,currentColor_12%,transparent)]" : "bg-[var(--surface-2)]",
            )
            .children(Icon(h, o.icon, 16))
        : null)
  const content = [
    lead,
    h.span
      .class("min-w-0 flex-1")
      .children(
        h.span.class("block truncate font-medium").children(o.label),
        o.sub ? h.span.class("block truncate text-xs text-[var(--muted)]").children(o.sub) : null,
      ),
    o.trailing ?? null,
    o.chevron
      ? h.span
          .attr("aria-hidden", "true")
          .class("inline-flex text-[var(--muted)] rtl:-scale-x-100", o.chevron !== "always" && "md:hidden")
          .children(Icon(h, "chevronRight", 16))
      : null,
  ] as const
  const row = o.href
    ? h.a
        .attrs({ href: o.href, "aria-current": o.current ? "page" : undefined, "aria-label": o.ariaLabel })
        .class(...cls)
        .children(...content)
    : o.onClick
      ? h.button
          .attrs({ type: "button", "aria-label": o.ariaLabel })
          .class(...cls)
          .on("click", o.onClick)
          .children(...content)
      : h.div.class(...cls).children(...content)
  return h.li
    .key(o.key)
    .attr("aria-label", !o.href && !o.onClick ? o.ariaLabel : undefined)
    .class("border-b border-[var(--rule)] last:border-b-0")
    .children(row)
}
