import { isBotMember, type RoomWithUnread } from "@nawah/contracts"
import { Badge, Icon, IconButton } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../app/messages.ts"
import type { Model } from "../app/model.ts"
import { AppRoute, roomHref } from "../app/route.ts"
import { openConversationId, orderedRooms } from "../app/select.ts"
import type { GroupView } from "@nawah/client"
import { memberCount } from "../features/conversation/members.ts"
import { GroupTitle, RoomGlyph } from "../features/group/header.ts"
import { SidebarThreads } from "../features/thread/threads.ts"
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
    SidebarThreads(h, model, view, r),
  )
}

const membersLine = (view: GroupView) => {
  const people = view.members.filter((m) => !isBotMember(m.memberId)).length
  return memberCount(people, view.members.length - people)
}

/** The rooms whose name has the search text; all of them without one. */
const filtered = (model: Model, view: GroupView) => {
  const q = model.ui.roomFilter?.groupId === view.group.id ? model.ui.roomFilter.text.trim().toLowerCase() : ""
  const rooms = orderedRooms(view)
  return { q, rooms: q ? rooms.filter((r) => r.room.name.toLowerCase().includes(q)) : rooms }
}

/** The top of the Group card (desktop): Back, name and member count, ⋯ across the card, then a room search. */
export const GroupCardHead = (h: H, model: Model, view: GroupView) =>
  h.div.class("group-card-head shrink-0 border-b border-[var(--glass-border)] px-3 pt-3 pb-2.5").children(
    h.div.class("flex items-center gap-1").children(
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
    ),
    h.div.class("mt-2 flex items-center gap-1").children(
      h.label
        .class(
          "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md bg-[color-mix(in_srgb,var(--ink)_6%,transparent)] px-3 text-sm text-[var(--muted)] focus-within:outline-2 focus-within:outline-[var(--accent)]",
        )
        .children(
          Icon(h, "search", 15),
          h.input
            .attrs({ type: "search", placeholder: t("searchRooms"), "aria-label": t("searchRooms") })
            .class("min-w-0 flex-1 bg-transparent text-[var(--ink)] outline-none placeholder:text-[var(--muted)]")
            .value(model.ui.roomFilter?.groupId === view.group.id ? model.ui.roomFilter.text : "")
            .on("input", ({ value }) => Message.ChangedRoomFilter({ groupId: view.group.id, text: value })),
        ),
    ),
  )

export const RoomsSidebar = (h: H, model: Model, view: GroupView) => {
  const { q, rooms } = filtered(model, view)
  const bySection = (sectionId: string | null) => rooms.filter((r) => r.room.sectionId === sectionId)
  return h.div.class("relative flex min-h-0 flex-1 flex-col").children(
    // The phone's header; on desktop the Group card's head says it.
    h.header.class("flex items-center gap-3 border-b border-[var(--rule)] px-4 py-3 md:hidden").children(
      h.a
        .attrs({ href: AppRoute.Home.href(), "aria-label": t("common.backToChats") })
        .class("-ms-1 inline-flex h-9 w-9 items-center justify-center rounded-md hover:bg-[var(--hover)] md:hidden")
        .children(Icon(h, "back", 20)),
      GroupTitle(h, model, view, membersLine(view)),
    ),
    h.nav
      .attr("aria-label", t("group.roomsIn", { name: view.group.name }))
      .class("min-h-0 flex-1 overflow-y-auto py-2")
      .children(
        bySection(null).length
          ? h.ul.class("mb-2").children(bySection(null).map((r) => RoomRow(h, model, view, r)))
          : null,
        q && rooms.length === 0
          ? h.p
              .attr("role", "status")
              .class("px-4 py-6 text-center text-sm text-[var(--muted)]")
              .children(t("noRoomsMatch"))
          : null,
        view.sections.map((s) => {
          const collapsed = model.ui.collapsedSections.includes(s.id) && !q
          if (q && bySection(s.id).length === 0) return null
          return h.section
            .key(s.id)
            .class("mb-2")
            .children(
              h.button
                .attrs({ type: "button", "aria-expanded": collapsed ? "false" : "true" })
                .class(
                  "flex w-full items-center gap-1 px-4 py-1.5 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase hover:text-[var(--ink)] rtl:normal-case rtl:tracking-normal",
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
  )
}
