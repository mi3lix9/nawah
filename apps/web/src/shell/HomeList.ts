import type { HomeRow } from "@nawah/contracts"
import {
  Avatar,
  Badge,
  BotBadge,
  colorFor,
  ContextMenu,
  type ContextMenuItem,
  Icon,
  type IconName,
  Menu,
} from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../app/messages.ts"
import type { Model } from "../app/model.ts"
import { AppRoute, conversationHref, groupHref, settingsRoute } from "../app/route.ts"
import { BotAvatar, GroupAvatar, PersonAvatar } from "../features/group/photo.ts"
import { botDot, listCollapsed, listKeptOpen, openConversationId, presenceOf, rowTime } from "../app/select.ts"
import { homeRowPreview, homeRowTitle, unreadConversations, unreadInbox } from "@nawah/client"
import { t } from "../i18n.ts"
import { AccountFooter } from "./AccountMenu.ts"

type H = Html.H<Message>

const AVATAR = 40

const RowAvatar = (h: H, model: Model, row: HomeRow) => {
  if (row.type === "group") return GroupAvatar(h, model, row.group, AVATAR)
  const c = row.conversation
  const bot = row.members.bots[0]
  if (c.kind === "bot-chat" && bot) return BotAvatar(h, model, bot.bot, { size: AVATAR, dot: botDot(model.store, bot) })
  const person = row.members.people[0]
  if (c.kind === "chat" && person) {
    return PersonAvatar(h, model, person.person, { size: AVATAR, dot: presenceOf(model.store, person) })
  }
  return Avatar(h, { name: homeRowTitle(row), color: colorFor(homeRowTitle(row)), size: AVATAR })
}

const preview = (h: H, model: Model, row: HomeRow) => {
  const p = homeRowPreview(model.store, row)
  return h.span
    .attr("dir", "auto")
    .class(
      "truncate",
      p.tone === "warn"
        ? "font-medium text-[var(--warn)]"
        : p.tone === "accent"
          ? "text-[var(--accent)]"
          : "text-[var(--muted)]",
    )
    .children(p.text)
}

const isActive = (model: Model, row: HomeRow) => {
  const r = model.route
  if (row.type === "group") return (r._tag === "Group" || r._tag === "Room") && r.params.groupId === row.group.id
  return openConversationId(model) === row.conversation.id
}

const Row = (h: H, model: Model, row: HomeRow) => {
  const title = homeRowTitle(row)
  const href = row.type === "group" ? groupHref(row.group.id) : conversationHref(row.conversation.id)
  const unread = row.type === "group" ? row.unreadRooms > 0 : row.unread
  const time = row.type === "group" ? row.lastActivityAt : (row.lastMessage?.createdAt ?? row.conversation.createdAt)
  const isBot = row.type === "conversation" && row.conversation.kind === "bot-chat"
  const label = [
    title,
    isBot ? t("who.bot") : row.type === "group" ? t("title.group") : null,
    row.mentioned ? t("common.mentionsYou") : null,
    row.type === "group" && row.unreadRooms > 0
      ? t("home.roomsUnread", { count: row.unreadRooms })
      : unread
        ? t("common.unread")
        : null,
  ]
    .filter(Boolean)
    .join(", ")
  const id = row.type === "group" ? row.group.id : row.conversation.id
  const role = row.type === "group" ? model.store.groups[row.group.id]?.me.role : undefined
  const items = (
    [
      { value: "open", label: t("ctx.open"), icon: "chevronRight", href },
      row.type === "conversation" && row.unread ? { value: "read", label: t("ctx.markRead"), icon: "check" } : null,
      { value: "copy", label: t("ctx.copyLink"), icon: "link" },
      row.type === "group" ? { value: "settings", label: t("settings.title"), icon: "gear", separated: true } : null,
      role !== undefined && role !== "owner"
        ? { value: "leave", label: t("group.leave"), icon: "logout", danger: true }
        : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  return ContextMenu(h, {
    key: `row-${id}`,
    label: t("ctx.chat"),
    open: model.ui.rowMenu === id,
    items,
    onOpen: Message.OpenedRowMenu({ id }),
    onClose: Message.ClosedRowMenu(),
    onPick: (v) =>
      v === "read"
        ? Message.ClickedMarkRead({ conversationId: id })
        : v === "copy"
          ? Message.ClickedCopyLink({ href })
          : v === "settings"
            ? Message.ClickedGroupSettings({ groupId: id })
            : v === "leave"
              ? Message.ClickedLeave({ groupId: id })
              : undefined,
    view: (m, popup) =>
      h.li.key(id).children(
        // Highlight and the rail's edge pill are styled in styles.css (.side-row), so the rail can draw them differently.
        // Right click or a long press opens the row's menu (the trigger wraps the link: the kit's trigger is a div).
        m.contextTrigger(h.div.attr("tabindex", "-1").class("ctx-target outline-none")).children(
          h.a
            .attrs({
              href,
              "aria-label": label,
              "aria-current": isActive(model, row) ? "page" : undefined,
              "data-unread": unread ? "" : undefined,
            })
            .class("side-row relative mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5")
            .children(
              h.span.attr("aria-hidden", "true").class("rail-pill"),
              h.span.class("relative shrink-0").children(
                RowAvatar(h, model, row),
                // On the rail the badges are hidden: unread shows as the edge pill, a mention as a dot on the avatar.
                row.mentioned
                  ? h.span
                      .attr("aria-hidden", "true")
                      .class(
                        "rail-only absolute -top-0.5 -inset-e-0.5 h-3 w-3 rounded-full bg-[var(--mention)] ring-2 ring-[var(--surface)]",
                      )
                  : null,
              ),
              h.div.class("rail-fade min-w-0 flex-1").children(
                h.div.class("flex items-center gap-1.5").children(
                  h.span
                    .attr("dir", "auto")
                    .class("truncate text-sm", unread ? "font-semibold" : "font-medium")
                    .children(title),
                  isBot ? BotBadge(h) : null,
                  h.span.class("ms-auto shrink-0 ps-2 text-xs text-[var(--muted)]").children(rowTime(time, Date.now())),
                ),
                h.div.class("flex items-center gap-1.5 text-[13px] leading-5").children(
                  preview(h, model, row),
                  h.span.class("ms-auto flex shrink-0 items-center gap-1 ps-2").children(
                    row.mentioned ? Badge(h, { tone: "mention", label: t("common.mentionsYou") }) : null,
                    row.type === "group"
                      ? row.unreadRooms > 0
                        ? Badge(h, {
                            count: row.unreadRooms,
                            label: t("home.roomsUnread", { count: row.unreadRooms }),
                          })
                        : null
                      : row.unread
                        ? Badge(h, { count: 1, label: t("common.unread") })
                        : null,
                  ),
                ),
              ),
            ),
        ),
        popup,
      ),
  })
}

/** Today's Inbox count; opens Inbox. Desktop only: the phone has the bottom bar. */
const InboxCount = (h: H, model: Model) => {
  const count = unreadInbox(model.store)
  const label = count > 0 ? t("withUnread", { label: t("tabs.inbox"), count }) : t("tabs.inbox")
  return h.a
    .attrs({
      href: AppRoute.Inbox.href(),
      "aria-label": label,
      title: label,
      "aria-current": model.route._tag === "Inbox" ? "page" : undefined,
    })
    .class(
      "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)] max-md:hidden",
      model.route._tag === "Inbox" && "bg-[var(--hover)] text-[var(--ink)]",
    )
    .children(
      Icon(h, "bell", 16),
      count > 0
        ? h.span
            .class(
              "flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-[11px] font-semibold tabular-nums text-[var(--accent-ink)]",
            )
            .children(String(count))
        : null,
    )
}

/** The rail's way back (Discord's home button): Chats and Inbox above the avatars, each with its count. On the rail
 *  they are icons with a count badge; in the peek the same rows show their names, so nothing moves under the pointer. */
const RailNav = (h: H, model: Model) => {
  const item = (o: { href: string; label: string; icon: IconName; count: number; active: boolean }) => {
    const label = o.count > 0 ? t("withUnread", { label: o.label, count: o.count }) : o.label
    return h.li.key(o.href).children(
      h.a
        .attrs({ href: o.href, "aria-label": label, title: label, "aria-current": o.active ? "page" : undefined })
        .class("side-row relative mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5")
        .children(
          h.span.attr("aria-hidden", "true").class("rail-pill"),
          h.span
            .class(
              "relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--ink)_7%,transparent)] text-[var(--ink-2)]",
            )
            .children(
              Icon(h, o.icon, 19),
              o.count > 0
                ? h.span
                    .attr("aria-hidden", "true")
                    .class(
                      "rail-only absolute -bottom-1 -inset-e-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold tabular-nums text-[var(--accent-ink)] ring-2 ring-[var(--surface)]",
                    )
                    .children(o.count > 99 ? "99+" : String(o.count))
                : null,
            ),
          h.span
            .class("rail-fade flex min-w-0 flex-1 items-center gap-2 text-sm font-medium")
            .children(
              h.span.class("truncate").children(o.label),
              o.count > 0 ? h.span.class("ms-auto").children(Badge(h, { count: o.count, label })) : null,
            ),
        ),
    )
  }
  return [
    h.ul
      .attr("aria-label", t("main"))
      .class("flex shrink-0 flex-col gap-px")
      .children(
        item({
          href: AppRoute.Home.href(),
          label: t("tabs.chats"),
          icon: "chat",
          count: unreadConversations(model.store),
          active: false,
        }),
        item({
          href: AppRoute.Inbox.href(),
          label: t("tabs.inbox"),
          icon: "bell",
          count: unreadInbox(model.store),
          active: model.route._tag === "Inbox",
        }),
      ),
    h.div.attr("aria-hidden", "true").class("mx-4 my-1.5 h-px shrink-0 bg-[var(--rule)]"),
  ]
}

const PinToggle = (h: H, model: Model) => {
  const open = listKeptOpen(model)
  return h.button
    .attrs({
      type: "button",
      "aria-label": open ? t("unpinList") : t("pinList"),
      "aria-pressed": open ? "true" : "false",
      title: open ? t("unpinList") : t("pinList"),
    })
    .on("click", Message.ToggledListPinned())
    .class(
      "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--hover)] max-md:hidden",
      open ? "text-[var(--ink)]" : "text-[var(--muted)]",
    )
    .children(Icon(h, "sidebar", 18))
}

const Search = (h: H, model: Model) =>
  h.label
    .class(
      "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-[var(--rule)] bg-[var(--bg)] px-2.5 text-[var(--muted)] shadow-xs focus-within:border-[var(--ink-2)]",
    )
    .children(
      Icon(h, "search", 15),
      h.input
        .attrs({ type: "search", placeholder: t("home.find"), "aria-label": t("home.find") })
        .class("w-full min-w-0 bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--muted)]")
        .value(model.ui.listFilter)
        .on("input", ({ value }) => Message.ChangedListFilter({ value })),
    )

type ListKind = Model["ui"]["listKind"]
const KINDS: ReadonlyArray<ListKind> = ["all", "unread", "people", "groups", "bots"]

/** Whether a row belongs under the chosen filter. */
export const ofKind = (row: HomeRow, kind: ListKind) => {
  const c = row.type === "conversation" ? row.conversation : null
  switch (kind) {
    case "all":
      return true
    case "unread":
      return row.type === "group" ? row.unreadRooms > 0 : row.unread
    case "people":
      return c?.kind === "chat"
    case "groups":
      return c === null || c.kind === "room"
    case "bots":
      return c?.kind === "bot-chat"
  }
}

/** Beside the search: which chats to show (All, Unread, People, Groups, Bots). Lit while one is picked. */
const FilterButton = (h: H, model: Model) => {
  const kind = model.ui.listKind
  const label = kind === "all" ? t("filterChats") : `${t("filterChats")}: ${t(`listKind.${kind}`)}`
  return h.div.class("relative shrink-0").children(
    h.button
      .attrs({
        type: "button",
        "aria-label": label,
        title: label,
        "aria-haspopup": "menu",
        "aria-expanded": model.ui.listKindMenu ? "true" : "false",
      })
      .on("click", Message.ToggledListKindMenu())
      .class(
        "relative inline-flex h-9 w-9 items-center justify-center rounded-md border shadow-xs transition-colors hover:bg-[var(--hover)]",
        kind === "all"
          ? "border-[var(--rule)] bg-[var(--bg)] text-[var(--ink)]"
          : "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]",
      )
      .children(Icon(h, "filter", 17)),
    model.ui.listKindMenu
      ? [
          // A click anywhere else closes the menu.
          h.button
            .attrs({ type: "button", tabindex: "-1", "aria-hidden": "true" })
            .class("fixed inset-0 z-20 cursor-default")
            .on("click", Message.ToggledListKindMenu()),
          Menu(h, t("filterChats"))
            .class("absolute end-0 top-full mt-1.5")
            .children(
              KINDS.map((k) =>
                h.button
                  .attrs({ type: "button", role: "menuitemradio", "aria-checked": k === kind ? "true" : "false" })
                  .class(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]",
                  )
                  .on("click", Message.PickedListKind({ kind: k }))
                  .children(
                    t(`listKind.${k}`),
                    k === kind ? h.span.class("ms-auto text-[var(--accent)]").children(Icon(h, "check", 15)) : null,
                  ),
              ),
            ),
        ]
      : null,
  )
}

/** New, as a row shaped like a chat (ChatGPT's "New chat"): first in the list, or at the rail's bottom. */
const NewRow = (h: H) =>
  h.button
    .attrs({ type: "button", "aria-label": t("newWhat"), title: t("newWhat") })
    .on("click", Message.ClickedNew({}))
    .class("side-row mx-2 flex w-[calc(100%-1rem)] shrink-0 items-center gap-3 rounded-lg px-2 py-1.5 text-start")
    .children(
      h.span
        .class(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--rule)] bg-[var(--surface-2)] text-[var(--ink)]",
        )
        .children(Icon(h, "compose", 18)),
      h.span.class("rail-fade truncate text-sm font-semibold").children(t("newChat")),
    )

export const HomeList = (h: H, model: Model) => {
  const rail = listCollapsed(model)
  const q = model.ui.listFilter.trim().toLowerCase()
  const rows = model.store.home.filter(
    // The rail has no filter control, so it shows every chat.
    (r) => (rail || ofKind(r, model.ui.listKind)) && (q === "" || homeRowTitle(r).toLowerCase().includes(q)),
  )
  return h.div.class("flex min-h-0 flex-1 flex-col").children(
    ...(rail
      ? // The rail: the toggle on its center line (18 + 36/2 = 36 = 72/2), then Chats and Inbox, then the avatars. The
        // peek fills the toggle's row with the search, and names the rows in place.
        [
          h.header
            .class("list-head flex h-14 shrink-0 items-center gap-2 ps-[18px] pe-3")
            .children(
              PinToggle(h, model),
              h.span
                .class("rail-fade flex min-w-0 flex-1 items-center gap-2")
                .children(Search(h, model), FilterButton(h, model)),
            ),
          ...RailNav(h, model),
        ]
      : [
          // Top: the title and today's Inbox count.
          h.header
            .class("list-head flex h-14 shrink-0 items-center gap-1 ps-[18px] pe-3 max-md:ps-4")
            .children(
              PinToggle(h, model),
              h.h1.class("me-auto ps-1 text-lg font-semibold tracking-tight max-md:ps-0").children(t("tabs.chats")),
              InboxCount(h, model),
            ),
          // Middle: search with the filter beside it, then the list.
          h.div
            .class("list-search flex shrink-0 items-center gap-2 px-3 pb-2")
            .children(Search(h, model), FilterButton(h, model)),
        ]),
    model.connection === "offline"
      ? h.p
          .attr("role", "status")
          .class("rail-fade mx-3 mb-2 rounded-md bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]")
          .children(t("home.reconnecting"))
      : null,
    h.nav
      .attr("aria-label", t("tabs.chats"))
      .class("min-h-0 flex-1 overflow-y-auto pb-2")
      .children(
        rail ? null : NewRow(h),
        rows.length === 0
          ? h.p
              .class("rail-fade px-6 py-10 text-center text-sm text-[var(--muted)]")
              .children(model.store.home.length === 0 ? t("home.empty") : t("home.noMatch"))
          : h.ul.class("flex flex-col gap-px").children(rows.map((row) => Row(h, model, row))),
      ),
    // On the rail New sits at the bottom, above me.
    rail ? h.div.class("shrink-0 py-1").children(NewRow(h)) : null,
    // Bottom: me, with the menu for status, Settings and the rest. The phone uses the bottom bar instead.
    h.div.class("shrink-0 max-md:hidden").children(AccountFooter(h, model)),
  )
}

export const BottomBar = (h: H, model: Model, unreadChats: number) => {
  const r = model.route._tag
  const settings = settingsRoute(model.route) !== null
  const inboxUnread = unreadInbox(model.store)
  const me = model.store.me
  const tab = (o: { href: string; label: string; active: boolean; icon: View.Input<Message>; badge: number }) =>
    h.a
      .attrs({
        href: o.href,
        "aria-current": o.active ? "page" : undefined,
        "aria-label": o.badge > 0 ? t("withUnread", { label: o.label, count: o.badge }) : o.label,
      })
      .class(
        "relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]",
        o.active ? "font-semibold text-[var(--accent)]" : "text-[var(--muted)]",
      )
      .children(
        h.span
          .class("relative flex h-7 w-12 items-center justify-center rounded-lg", o.active && "bg-[var(--accent-soft)]")
          .children(
            o.icon,
            o.badge > 0
              ? h.span
                  .class(
                    "absolute -top-1 inset-e-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--accent-ink)] ring-2 ring-[var(--bg)]",
                  )
                  .children(String(o.badge))
              : null,
          ),
        o.label,
      )
  return h.nav
    .attr("aria-label", t("main"))
    .class("flex shrink-0 border-t border-[var(--rule)] bg-[var(--bg)]")
    .children(
      tab({
        href: AppRoute.Home.href(),
        label: t("tabs.chats"),
        active: r !== "Inbox" && !settings,
        icon: Icon(h, "chat", 20),
        badge: unreadChats,
      }),
      tab({
        href: AppRoute.Inbox.href(),
        label: t("tabs.inbox"),
        active: r === "Inbox",
        icon: Icon(h, "bell", 20),
        badge: inboxUnread,
      }),
      tab({
        href: AppRoute.Settings.href(),
        label: t("tabs.settings"),
        active: settings,
        icon: me ? PersonAvatar(h, model, me.person, { size: 22 }) : Icon(h, "user", 20),
        badge: 0,
      }),
    )
}
