import { isBotMember, type RoomWithUnread } from "@nawah/contracts"
import { Badge, Icon } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../app/messages.ts"
import type { Model } from "../app/model.ts"
import { AppRoute, roomHref } from "../app/route.ts"
import { openConversationId, orderedRooms } from "../app/select.ts"
import type { GroupView } from "@nawah/client"
import { GroupMenu, GroupMenuButton } from "../features/group/menu.ts"
import { GroupAvatar } from "../features/group/photo.ts"
import { t } from "../i18n.ts"

type H = Html.H<Message>

const RoomRow = (h: H, model: Model, view: GroupView, r: RoomWithUnread) => {
  const active = openConversationId(model) === r.room.conversationId
  return h.li.key(r.room.id).children(
    h.a
      .attrs({
        href: roomHref(view.group.id, r.room.id),
        "aria-current": active ? "page" : undefined,
        "aria-label": [
          `#${r.room.name}`,
          r.mentioned ? t("common.mentionsYou") : null,
          r.unread ? t("common.unread") : null,
        ]
          .filter(Boolean)
          .join(", "),
      })
      .class(
        "mx-2 flex items-center gap-2 rounded-xl px-3 py-1.5 text-[15px] transition hover:bg-[var(--hover)]",
        active && "bg-[var(--selected)] hover:bg-[var(--selected)]",
        r.unread ? "font-semibold text-[var(--ink)]" : "text-[var(--ink-2)]",
      )
      .children(
        h.span.class("text-[var(--muted)]").children(Icon(h, "hash", 17)),
        h.span.attr("dir", "auto").class("truncate").children(r.room.name),
        h.span
          .class("ms-auto flex items-center gap-1")
          .children(
            r.mentioned ? Badge(h, { tone: "mention", label: t("common.mentionsYou") }) : null,
            r.unread ? Badge(h, { count: 1, label: t("common.unread") }) : null,
          ),
      ),
  )
}

export const RoomsSidebar = (h: H, model: Model, view: GroupView) => {
  const rooms = orderedRooms(view)
  const people = view.members.filter((m) => !isBotMember(m.memberId)).length
  const bots = view.members.length - people
  const bySection = (sectionId: string | null) => rooms.filter((r) => r.room.sectionId === sectionId)
  const canManage = view.me.role !== "member"
  return h.div.class("relative flex min-h-0 flex-1 flex-col").children(
    h.header.class("flex items-center gap-3 border-b border-[var(--rule)] px-4 py-3").children(
      h.a
        .attrs({ href: AppRoute.Home.href(), "aria-label": t("common.backToChats") })
        .class("-ms-1 inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--hover)] md:hidden")
        .children(Icon(h, "back", 20)),
      GroupAvatar(h, model, view.group, 40),
      h.div
        .class("min-w-0 flex-1")
        .children(
          h.h2.attr("dir", "auto").class("truncate text-[17px] font-semibold").children(view.group.name),
          h.p
            .class("truncate text-xs text-[var(--muted)]")
            .children(
              `${t("group.members", { count: people })}${bots ? ` · ${t("group.bots", { count: bots })}` : ""}`,
            ),
        ),
      GroupMenuButton(h, model),
    ),
    GroupMenu(h, model, view),
    h.nav
      .attr("aria-label", t("group.roomsIn", { name: view.group.name }))
      .class("min-h-0 flex-1 overflow-y-auto py-2")
      .children(
        bySection(null).length
          ? h.ul.class("mb-2").children(bySection(null).map((r) => RoomRow(h, model, view, r)))
          : null,
        view.sections.map((s) => {
          const collapsed = model.ui.collapsedSections.includes(s.id)
          return h.section
            .key(s.id)
            .class("mb-2")
            .children(
              h.button
                .attrs({ type: "button", "aria-expanded": collapsed ? "false" : "true" })
                .class(
                  "flex w-full items-center gap-1 px-4 py-1.5 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase hover:text-[var(--ink)]",
                )
                .on("click", Message.ToggledSection({ sectionId: s.id }))
                .children(
                  h.span.class(collapsed ? "-rotate-90 rtl:rotate-90" : "").children(Icon(h, "chevronDown", 14)),
                  h.span.attr("dir", "auto").children(s.name),
                ),
              collapsed ? null : h.ul.children(bySection(s.id).map((r) => RoomRow(h, model, view, r))),
            )
        }),
      ),
    canManage
      ? h.footer.class("border-t border-[var(--rule)] p-2").children(
          h.button
            .attr("type", "button")
            .class(
              "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-[15px] text-[var(--ink-2)] hover:bg-[var(--hover)]",
            )
            .on("click", Message.ClickedAddRoom({ groupId: view.group.id }))
            .children(Icon(h, "plus", 18), t("group.addRoom")),
        )
      : null,
  )
}
