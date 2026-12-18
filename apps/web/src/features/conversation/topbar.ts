// The top bar: its capsules, the room title, and the thread crumb (`› thread`) for Bot chats and one-room Groups.
import { Icon } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { rootOf, threadName } from "../../app/select.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

/** The open thread's name, or null when none is open. */
export const openThreadName = (model: Model) => {
  if (model.ui.threadRootId === null) return null
  const root = rootOf(model)
  return (root && threadName(root)) || t("title.thread")
}

const Sep = (h: H) =>
  h.span
    .attr("aria-hidden", "true")
    .class("shrink-0 text-[var(--muted)] rtl:-scale-x-100")
    .children(Icon(h, "chevronRight", 16))

/** "› Release plan", for after a title; null without an open thread. */
export const ThreadCrumb = (h: H, model: Model) => {
  const name = openThreadName(model)
  return name === null
    ? null
    : [
        Sep(h),
        h.span
          .attrs({ dir: "auto", "aria-current": "page", title: name, "data-crumb": "thread" })
          .class("min-w-0 truncate text-[var(--ink-2)]")
          .children(name),
      ]
}

/** The Room's title line: `# founders`. An open thread is named in the rooms sidebar, not here. */
export const RoomCrumbs = (h: H, roomName: string) =>
  h.span
    .attrs({ "data-crumbs": "" })
    .class("flex min-w-0 items-center gap-1 text-[17px] font-semibold")
    .children(h.span.attr("dir", "auto").class("truncate").children(roomName))

/**
 * The top bar over the wallpaper: Back (phone), a title capsule and an actions capsule. On a phone Back and one joined
 * title-and-actions capsule sit in a grid (auto · 1fr), so the title takes what's left and nothing overlaps.
 */
export const TopBar = <
  B extends View.Children<Message>,
  T extends View.Children<Message>,
  A extends View.Children<Message>,
  E extends View.Children<Message>,
>(
  h: H,
  back: B,
  title: T,
  actions: A | null,
  /** After the actions, a round capsule of its own (a Bot chat's threads drawer on a phone). */
  end: E | null = null,
  /** The actions capsule has nothing on a phone: hide it there. */
  actionsDesktopOnly = false,
) =>
  h.header
    .attr("data-topbar", "")
    .class(
      "glass-top relative flex items-center gap-2 max-md:grid",
      end === null ? "max-md:grid-cols-[auto_minmax(0,1fr)]" : "max-md:grid-cols-[auto_minmax(0,1fr)_auto]",
    )
    .children(
      OpenListButton(h),
      back,
      // On a phone the title and actions join into one capsule; Back stays its own. On desktop the wrapper is
      // `display: contents`, so the two capsules float apart as before.
      h.div
        .attr("data-bar", "")
        .class("glass-pill flex min-w-0 items-center md:contents")
        .children(
          h.div
            .attr("data-title", "")
            .class("glass-pill flex min-w-0 items-center gap-3 pe-5 max-md:flex-1 max-md:gap-2 max-md:pe-2")
            .children(title),
          actions === null
            ? null
            : h.div
                .attr("data-header-actions", "")
                .class(
                  "glass-pill ms-auto flex shrink-0 items-center gap-1.5 px-2",
                  actionsDesktopOnly && "max-md:hidden",
                )
                .children(actions),
        ),
      end,
    )

/**
 * Brings the closed chat list back (⌘B). Hidden (styles.css `.open-list`) unless the first pane on screen is marked
 * `data-list-closed`: a round capsule in a top bar, or a plain icon button in a column's header.
 */
export const OpenListButton = (h: H, look: "pill" | "plain" = "pill", hides = true) =>
  h.button
    .attrs({ type: "button", "aria-label": t("pinList"), title: t("pinList"), "data-open-list": "" })
    .class(
      hides ? "open-list" : "inline-flex",
      "shrink-0 items-center justify-center",
      look === "pill"
        ? "glass-pill w-12"
        : "h-9 w-9 rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]",
    )
    .on("click", Message.ToggledListPinned())
    .children(Icon(h, "sidebar", 18))

/** Back to `href`, a round capsule of its own on a phone. */
export const BackPill = (h: H, href: string) =>
  h.a
    .attrs({ href, "aria-label": t("common.back") })
    .class("glass-pill flex w-12 shrink-0 items-center justify-center md:hidden")
    .children(Icon(h, "back", 20))

/**
 * Who the chat is with, the same in every top bar (DM, Group, Bot): photo, name, one line under it. The whole title is
 * one button (Telegram): it opens the profile, or the settings of a Group or Bot of mine. No separate gear.
 */
export const ChatTitle = (
  h: H,
  o: {
    avatar: View.Input<Message>
    name: string
    /** After the name: a Bot badge, a "› thread" crumb. */
    after?: View.Input<Message>
    sub: View.Input<Message>
    /** The sub line is live state (a Bot's), read out as it changes. */
    live?: boolean
    label: string
    onClick: Message
  },
) =>
  h.button
    .attrs({ type: "button", title: o.label, "aria-label": `${o.name}, ${o.label}`, "data-chat-title": "" })
    .class(
      "-my-1 -ms-1 flex min-w-0 flex-1 items-center gap-3 rounded-full py-1 ps-1 pe-2 text-start hover:bg-[var(--hover)]",
    )
    .on("click", o.onClick)
    .children(
      o.avatar,
      h.span.class("min-w-0 flex-1").children(
        h.span
          .class("flex min-w-0 items-center gap-1.5 text-[17px] font-semibold")
          .children(h.span.attr("dir", "auto").class("truncate").children(o.name), o.after ?? null),
        h.span
          .attrs({ dir: "auto", ...(o.live ? { role: "status", "aria-live": "polite" } : {}) })
          .class("block truncate text-xs font-normal text-[var(--muted)]")
          .children(o.sub),
      ),
    )
