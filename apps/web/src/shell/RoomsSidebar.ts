import { isBotMember, type RoomWithUnread } from "@nawah/contracts"
import { Badge, ContextMenu, type ContextMenuItem, Icon, IconButton } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../app/messages.ts"
import type { Model } from "../app/model.ts"
import { AppRoute, roomHref } from "../app/route.ts"
import { openConversationId, orderedRooms } from "../app/select.ts"
import { can, type GroupView } from "@nawah/client"
import { memberCount } from "../features/conversation/members.ts"
import { OpenListButton } from "../features/conversation/topbar.ts"
import { GroupTitle, RoomGlyph } from "../features/group/header.ts"
import { SidebarThreads } from "../features/thread/threads.ts"
import { t } from "../i18n.ts"

type H = Html.H<Message>

const RoomRow = (h: H, model: Model, view: GroupView, r: RoomWithUnread) => {
  const active = openConversationId(model) === r.room.conversationId
  const href = roomHref(view.group.id, r.room.id)
  const items = (
    [
      { value: "open", label: t("ctx.open"), icon: "hash", href },
      r.unread ? { value: "read", label: t("ctx.markRead"), icon: "check" } : null,
      { value: "copy", label: t("ctx.copyLink"), icon: "link" },
      can(view.myPermissions, "ManageRooms")
        ? { value: "settings", label: t("roomSettings"), icon: "gear", separated: true }
        : null,
      can(view.myPermissions, "ManageRooms") && view.rooms.length > 1
        ? { value: "delete", label: t("deleteRoom"), icon: "trash", danger: true }
        : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  return ContextMenu(h, {
    key: `room-${r.room.id}`,
    label: t("ctx.room"),
    open: model.ui.rowMenu === r.room.id,
    items,
    onOpen: Message.OpenedRowMenu({ id: r.room.id }),
    onClose: Message.ClosedRowMenu(),
    onPick: (v) =>
      v === "read"
        ? Message.ClickedMarkRead({ conversationId: r.room.conversationId })
        : v === "copy"
          ? Message.ClickedCopyLink({ href })
          : v === "settings"
            ? Message.ClickedRoomSettings({ roomId: r.room.id })
            : v === "delete"
              ? Message.ClickedDeleteRoom({ roomId: r.room.id })
              : undefined,
    view: (m, popup) =>
      h.li.key(r.room.id).children(
        m.contextTrigger(h.div.attr("tabindex", "-1").class("outline-none")).children(
          h.a
            .attrs({
              href,
              "aria-current": active ? "page" : undefined,
              "aria-label": [
                `#${r.room.name}`,
                r.mentioned ? t("common.mentionsYou") : null,
                r.unread ? t("common.unread") : null,
              ]
                .filter(Boolean)
                .join(", "),
            })
            // The open room is a filled accent pill (Telegram's selected topic).
            .class(
              "mx-2 flex items-center gap-2 rounded-md px-3 py-1.5 text-[15px] transition",
              active
                ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                : "hover:bg-[color-mix(in_srgb,var(--ink)_7%,transparent)]",
              !active && (r.unread ? "font-semibold text-[var(--ink)]" : "text-[var(--ink-2)]"),
            )
            .children(
              h.span.class(active ? "opacity-80" : "text-[var(--muted)]").children(RoomGlyph(h, r.room.icon)),
              h.span.attr("dir", "auto").class("truncate").children(r.room.name),
              h.span
                .class("ms-auto flex items-center gap-1")
                .children(
                  r.mentioned ? Badge(h, { tone: "mention", label: t("common.mentionsYou") }) : null,
                  r.unread ? Badge(h, { count: 1, label: t("common.unread") }) : null,
                ),
            ),
        ),
        popup,
        SidebarThreads(h, model, view, r),
      ),
  })
}

/** A Section's header: folds its rooms; for owner and admins, a right click edits or deletes it. */
const SectionHead = (h: H, model: Model, view: GroupView, s: GroupView["sections"][number]) => {
  const collapsed = model.ui.collapsedSections.includes(s.id)
  const head = h.button
    .attrs({ type: "button", "aria-expanded": collapsed ? "false" : "true" })
    .class(
      "flex w-full items-center gap-1 px-4 py-1.5 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase hover:text-[var(--ink)] rtl:normal-case rtl:tracking-normal",
    )
    .on("click", Message.ToggledSection({ sectionId: s.id }))
    .children(
      h.span.class(collapsed ? "-rotate-90 rtl:rotate-90" : "").children(Icon(h, "chevronDown", 14)),
      h.span.attr("dir", "auto").children(s.name),
    )
  if (!can(view.myPermissions, "ManageRooms")) return head
  const id = `section-${s.id}`
  return ContextMenu(h, {
    key: id,
    label: t("ctx.section"),
    open: model.ui.rowMenu === id,
    items: [
      { value: "edit", label: t("ctx.editSection"), icon: "edit" },
      { value: "delete", label: t("deleteSection"), icon: "trash", danger: true, separated: true },
    ],
    onOpen: Message.OpenedRowMenu({ id }),
    onClose: Message.ClosedRowMenu(),
    onPick: (v) =>
      v === "edit"
        ? Message.ClickedSectionSettings({ groupId: view.group.id, sectionId: s.id })
        : v === "delete"
          ? Message.PickedDeleteSection({ groupId: view.group.id, sectionId: s.id })
          : undefined,
    view: (m, popup) =>
      h.div.children(m.contextTrigger(h.div.attr("tabindex", "-1").class("outline-none")).children(head), popup),
  })
}

const membersLine = (view: GroupView) => {
  const people = view.members.filter((m) => !isBotMember(m.memberId)).length
  return memberCount(people, view.members.length - people)
}

/** The top of the rooms column: Back, the Group's name and member count, and ⋯ (Group settings). */
const GroupHead = (h: H, model: Model, view: GroupView) =>
  h.header
    .class("flex shrink-0 items-center gap-1 px-3 pt-3 pb-2 max-md:border-b max-md:border-[var(--rule)] max-md:pb-3")
    .children(
      OpenListButton(h, "plain"),
      h.a
        .attrs({ href: AppRoute.Home.href(), "aria-label": t("common.backToChats"), title: t("common.backToChats") })
        .class(
          "-ms-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--ink)_7%,transparent)]",
        )
        // ‹ toward the chat list: the start side in either direction.
        .children(h.span.class("-scale-x-100 rtl:scale-x-100").children(Icon(h, "chevronRight", 20))),
      GroupTitle(h, model, view, membersLine(view)),
      IconButton(h, { label: t("settings.title"), icon: "more", size: 18 })
        .class("h-9 w-9 shrink-0 rounded-md")
        .on("click", Message.ClickedGroupSettings({ groupId: view.group.id })),
    )

export const RoomsSidebar = (h: H, model: Model, view: GroupView) => {
  const rooms = orderedRooms(view)
  const bySection = (sectionId: string | null) => rooms.filter((r) => r.room.sectionId === sectionId)
  return h.div.class("relative flex min-h-0 flex-1 flex-col").children(
    GroupHead(h, model, view),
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
              SectionHead(h, model, view, s),
              collapsed ? null : h.ul.children(bySection(s.id).map((r) => RoomRow(h, model, view, r))),
            )
        }),
      ),
  )
}
