import { Html } from "effect/ui/html"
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
  primary: "bg-[var(--ink)] text-[var(--bg)] hover:opacity-90",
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
      "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-medium whitespace-nowrap transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50",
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
      "inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)]",
    )
    .children(Icon(h, o.icon, o.size ?? 20))

/** A modal sheet: centered card on desktop; on mobile a bottom sheet, or a full screen with `full`. `open` comes from the Model. */
export const Sheet = <M>(
  h: Html.H<M>,
  o: { readonly label: string; readonly open: boolean; readonly onCancel: M; readonly full?: boolean },
) =>
  h.dialog
    .attr("aria-label", o.label)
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

export const Toast = <M>(h: Html.H<M>, o: { readonly text: string; readonly onClose: M }) =>
  h.div
    .attrs({ role: "status", "aria-live": "polite" })
    .class(
      "fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-[var(--ink)] px-4 py-2 text-sm text-[var(--bg)] shadow-[var(--shadow)] md:bottom-6",
    )
    .children(
      h.span(o.text),
      h.button
        .attrs({ type: "button", "aria-label": tUi("dismiss") })
        .class("opacity-70 hover:opacity-100")
        .on("click", o.onClose)
        .children(Icon(h, "close", 14)),
    )

export const classNames = Html.classNames
