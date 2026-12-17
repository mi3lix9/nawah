import type { GroupView } from "@nawah/client"
import { Icon } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { GroupAvatar } from "./photo.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

/** The Group's photo and name in a header: one button that opens Group settings, Telegram-style. */
export const GroupTitle = (
  h: H,
  model: Model,
  view: GroupView,
  sub: View.Input<Message>,
  /** After the name, e.g. "› thread" (the breadcrumb). */
  crumb: View.Input<Message> = null,
) =>
  h.button
    .attrs({ type: "button", title: t("settings.title") })
    .class("-my-1 -ms-1 flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 ps-1 text-start hover:bg-[var(--hover)]")
    .on("click", Message.ClickedGroupSettings({ groupId: view.group.id }))
    .children(
      GroupAvatar(h, model, view.group, 40),
      h.span
        .class("min-w-0 flex-1")
        .children(
          h.span
            .class("flex min-w-0 items-center gap-1 text-[17px] font-semibold")
            .children(h.span.attr("dir", "auto").class("truncate").children(view.group.name), crumb),
          h.span.attr("dir", "auto").class("block truncate text-xs text-[var(--muted)]").children(sub),
        ),
    )

/** A room's icon: its emoji, or # without one. */
export const RoomGlyph = (h: H, icon: string | null, size = 17) =>
  icon
    ? h.span
        .attr("aria-hidden", "true")
        .class("inline-flex items-center justify-center leading-none")
        .style({ width: `${size + 2}px`, height: `${size + 2}px`, fontSize: `${size}px` })
        .children(icon)
    : Icon(h, "hash", size)

const ICONS = ["💬", "📢", "🎨", "🚀", "🐛", "📦", "📅", "💡", "📚", "🎮", "🏠", "⚙️", "❤️", "🎉"]

/** # (none), a row of common emoji, and a box for any other. `value` "" is none. */
export const RoomIconPicker = (h: H, value: string, pick: (value: string) => Message) =>
  h.div
    .attrs({ role: "group", "aria-label": t("roomIcon") })
    .class("flex flex-col gap-2")
    .children(
      h.span.class("text-sm font-medium").children(t("roomIcon")),
      h.div.class("flex flex-wrap gap-1").children(
        ["", ...ICONS].map((e) =>
          h.button
            .attrs({
              type: "button",
              "aria-label": e === "" ? t("roomIconNone") : e,
              "aria-pressed": value === e ? "true" : "false",
            })
            .class(
              "flex h-9 w-9 items-center justify-center rounded-xl text-lg hover:bg-[var(--hover)]",
              value === e && "bg-[var(--selected)] ring-1 ring-[var(--accent)]",
            )
            .on("click", pick(e))
            .children(e === "" ? Icon(h, "hash", 17) : e),
        ),
        h.input
          .attrs({ "aria-label": t("roomIconOther"), placeholder: "🙂", maxlength: "16" })
          .class(
            "h-9 w-14 rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] text-center text-lg outline-none focus:border-[var(--accent)]",
          )
          .value(ICONS.includes(value) ? "" : value)
          .on("input", ({ value }) => pick(value.trim())),
      ),
    )
