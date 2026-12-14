import { Html } from "effect/ui/html"
import { Icon, type IconName } from "./Icon.ts"

/** Up to two initials: "Ali Al-Shaikh" → "AA", "atlas" → "A". */
export const initials = (name: string): string => {
  const parts = name
    .trim()
    .split(/[\s-]+/)
    .filter((p) => /[\p{L}\p{N}]/u.test(p))
  const letters = parts.map((p) => [...p].find((c) => /[\p{L}\p{N}]/u.test(c)) ?? "")
  return (letters.length > 1 ? letters[0]! + letters.at(-1)! : (letters[0] ?? "?")).toUpperCase()
}

/** A stable color for things without one (Groups), from their name. */
export const colorFor = (seed: string): string => {
  const palette = ["#0f766e", "#2563eb", "#7c3aed", "#db2777", "#c2410c", "#15803d", "#0e7490", "#4f46e5"]
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return palette[h % palette.length]!
}

/** People: online/away/dnd/offline. Bots: idle/working/needs-you/off. */
export type Dot = "online" | "away" | "dnd" | "offline" | "idle" | "working" | "needs-you" | "off"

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

const dotWords: Record<Dot, string> = {
  online: "Online",
  away: "Away",
  dnd: "Do not disturb",
  offline: "Offline",
  idle: "Idle",
  working: "Working",
  "needs-you": "Needs you",
  off: "Off",
}

export const dotLabel = (dot: Dot): string => dotWords[dot]

export const StatusDot = <M>(h: Html.H<M>, dot: Dot, size = 10) =>
  h.span
    .class("inline-block rounded-full ring-2 ring-[var(--bg)]", dot === "working" && "animate-pulse")
    .style({ width: `${size}px`, height: `${size}px`, background: dotColor[dot] })
    .attrs({ role: "img", "aria-label": dotWords[dot] })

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
}

export const Avatar = <M>(h: Html.H<M>, o: AvatarOptions) => {
  const size = o.size ?? 40
  const radius = o.shape === "square" ? `${Math.round(size * 0.28)}px` : "9999px"
  return h.span
    .class("relative inline-flex shrink-0")
    .style({ width: `${size}px`, height: `${size}px` })
    .attr("aria-hidden", "true")
    .children(
      h.span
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
            .style({ right: "-1px", bottom: "-1px" })
            .children(StatusDot(h, o.dot, Math.max(9, Math.round(size * 0.27))))
        : null,
    )
}

export const BotBadge = <M>(h: Html.H<M>) =>
  h.span
    .class(
      "inline-flex items-center gap-0.5 rounded-md bg-[var(--bot-soft)] px-1.5 py-px text-[10px] font-semibold tracking-wide text-[var(--bot)]",
    )
    .children(Icon(h, "bot", 11), "BOT")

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
  secondary: "border border-[var(--rule-strong)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--hover)]",
  ghost: "text-[var(--ink-2)] hover:bg-[var(--hover)]",
  danger: "border border-[var(--rule-strong)] text-[var(--danger)] hover:bg-[var(--danger-soft)]",
  warn: "bg-[var(--warn)] text-[var(--warn-ink)] hover:opacity-90",
}

/** A variant's color classes. */
export const buttonClass = (variant: ButtonVariant) => variants[variant]

export const Button = <M>(h: Html.H<M>, variant: ButtonVariant = "secondary") =>
  h.button
    .attr("type", "button")
    .class(
      "inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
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
      "inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)]",
    )
    .children(Icon(h, o.icon, o.size ?? 20))

/** A modal sheet: centered card on desktop, bottom sheet on mobile. `open` comes from the Model. */
export const Sheet = <M>(h: Html.H<M>, o: { readonly label: string; readonly open: boolean; readonly onCancel: M }) =>
  h.dialog
    .attr("aria-label", o.label)
    .modal(o.open)
    .on("cancel", o.onCancel)
    .class(
      "m-auto w-[min(560px,calc(100vw-24px))] max-h-[85vh] overflow-auto rounded-2xl border border-[var(--rule)] bg-[var(--bg)] p-0 text-[var(--ink)] shadow-[var(--shadow)] backdrop:bg-black/40 max-md:mb-0 max-md:w-full max-md:rounded-b-none",
    )

/** A small floating menu anchored by the caller's layout. Items are buttons with role menuitem. */
export const Menu = <M>(h: Html.H<M>, label: string) =>
  h.div
    .attrs({ role: "menu", "aria-label": label })
    .class(
      "z-30 min-w-44 overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--bg)] py-1 text-sm shadow-[var(--shadow)]",
    )

export const MenuItem = <M>(
  h: Html.H<M>,
  o: { readonly label: string; readonly icon?: IconName; readonly danger?: boolean },
) =>
  h.button
    .attr("type", "button")
    .attr("role", "menuitem")
    .class(
      "flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[var(--hover)]",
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
        .attrs({ type: "button", "aria-label": "Dismiss" })
        .class("opacity-70 hover:opacity-100")
        .on("click", o.onClose)
        .children(Icon(h, "close", 14)),
    )

export const classNames = Html.classNames
