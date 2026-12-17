import type { GroupView } from "@nawah/client"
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
