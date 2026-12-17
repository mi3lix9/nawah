import { Icon, type IconName } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { Message } from "../../app/messages.ts"

type H = Html.H<Message>

/** Telegram-style settings: a small heading over a card of rows. Shared by My settings and Group settings. */
export const SettingsGroup = (
  h: H,
  o: { readonly title?: string; readonly label?: string; readonly key?: string; readonly action?: View.Input<Message> },
  ...rows: ReadonlyArray<View.Input<Message>>
) =>
  h.section
    .key(o.key ?? o.label ?? o.title ?? "")
    .attr("aria-label", o.label ?? o.title)
    .children(
      o.title
        ? h.div
            .class("flex items-center gap-2 px-3 pb-1")
            .children(
              h.h3
                .attr("dir", "auto")
                .class("min-w-0 flex-1 truncate text-xs font-semibold tracking-wide text-[var(--muted)] uppercase")
                .children(o.title),
              o.action ?? null,
            )
        : null,
      h.ul.class("overflow-hidden rounded-xl bg-[var(--surface)]").children(...rows),
    )

export interface RowOptions {
  readonly key: string
  readonly label: View.Input<Message>
  /** An icon in a soft tile, or any leading view (an avatar). */
  readonly icon?: IconName
  readonly lead?: View.Input<Message>
  readonly sub?: View.Input<Message>
  readonly trailing?: View.Input<Message>
  readonly href?: string
  readonly onClick?: Message
  readonly current?: boolean
  readonly tone?: "accent" | "danger"
  readonly ariaLabel?: string
  /** Shows a › on phones, where the row opens a page. */
  readonly chevron?: boolean
}

/** One row: lead, label over an optional sub line, trailing. A link with `href`, a button with `onClick`, plain otherwise. */
export const SettingsRow = (h: H, o: RowOptions) => {
  const cls = [
    "flex w-full items-center gap-3 px-3 py-2 text-start text-[15px]",
    (o.href || o.onClick) && "hover:bg-[var(--hover)]",
    o.current && "md:bg-[var(--selected)] md:font-semibold md:hover:bg-[var(--selected)]",
    o.tone === "accent" && "text-[var(--accent)]",
    o.tone === "danger" && "text-[var(--danger)]",
  ]
  const lead =
    o.lead ??
    (o.icon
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
        h.span.class("block truncate").children(o.label),
        o.sub ? h.span.class("block truncate text-xs text-[var(--muted)]").children(o.sub) : null,
      ),
    o.trailing ?? null,
    o.chevron
      ? h.span
          .attr("aria-hidden", "true")
          .class("inline-block text-[var(--muted)] md:hidden rtl:-scale-x-100")
          .children("›")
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
