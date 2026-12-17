import { IconButton, Menu, MenuItem } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import type { GroupView } from "@nawah/client"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

export const GroupMenuButton = (h: H, model: Model) =>
  IconButton(h, { label: t("groupMenu"), icon: "chevronDown" })
    .attrs({ "aria-expanded": model.ui.groupMenu ? "true" : "false", "aria-haspopup": "menu" })
    .on("click", Message.ToggledGroupMenu())

/** Settings, Add room, Invite, Add Bot, Leave (SPEC §10.3). Shown under the rooms sidebar header, or the room header of a one-room Group. */
export const GroupMenu = (h: H, model: Model, view: GroupView) =>
  model.ui.groupMenu
    ? Menu(h, t("groupMenu"))
        .class("absolute top-14 inset-e-3 z-20")
        .children(
          MenuItem(h, { label: t("settings"), icon: "wrench" }).on(
            "click",
            Message.ClickedGroupSettings({ groupId: view.group.id }),
          ),
          view.me.role !== "member"
            ? MenuItem(h, { label: t("addRoom"), icon: "plus" }).on(
                "click",
                Message.ClickedAddRoom({ groupId: view.group.id }),
              )
            : null,
          MenuItem(h, { label: t("invitePeople"), icon: "link" }).on(
            "click",
            Message.ClickedInvite({ groupId: view.group.id }),
          ),
          MenuItem(h, { label: t("addBot"), icon: "bot" }).on(
            "click",
            Message.ClickedAddBot({ groupId: view.group.id }),
          ),
          view.me.role !== "owner"
            ? MenuItem(h, { label: t("leaveGroup"), icon: "logout", danger: true }).on(
                "click",
                Message.ClickedLeave({ groupId: view.group.id }),
              )
            : null,
        )
    : null
