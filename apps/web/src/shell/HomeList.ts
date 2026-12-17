import type { HomeRow } from "@nawah/contracts"
import { Avatar, Badge, BotBadge, colorFor, Icon } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../app/messages.ts"
import type { Model } from "../app/model.ts"
import { AppRoute, conversationHref, groupHref, settingsRoute } from "../app/route.ts"
import { BotAvatar, GroupAvatar, PersonAvatar } from "../features/group/photo.ts"
import { botDot, openConversationId, presenceOf, rowTime } from "../app/select.ts"
import { homeRowPreview, homeRowTitle, unreadInbox } from "@nawah/client"
import { t } from "../i18n.ts"

type H = Html.H<Message>

const RowAvatar = (h: H, model: Model, row: HomeRow) => {
  if (row.type === "group") return GroupAvatar(h, model, row.group, 48)
  const c = row.conversation
  const bot = row.members.bots[0]
  if (c.kind === "bot-chat" && bot) return BotAvatar(h, model, bot.bot, { size: 48, dot: botDot(model.store, bot) })
  const person = row.members.people[0]
  if (c.kind === "chat" && person) {
    return PersonAvatar(h, model, person.person, { size: 48, dot: presenceOf(model.store, person) })
  }
  return Avatar(h, { name: homeRowTitle(row), color: colorFor(homeRowTitle(row)), size: 48 })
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
  return h.li.key(row.type === "group" ? row.group.id : row.conversation.id).children(
    h.a
      .attrs({ href, "aria-label": label, "aria-current": isActive(model, row) ? "page" : undefined })
      .class(
        "mx-2 flex items-center gap-3 rounded-2xl px-2.5 py-2 transition hover:bg-[var(--hover)] active:scale-[0.98]",
        isActive(model, row) && "bg-[var(--selected)] hover:bg-[var(--selected)]",
      )
      .children(
        h.span.class("relative shrink-0").children(
          RowAvatar(h, model, row),
          // On the rail the badges are hidden, so a dot on the avatar says unread.
          unread || row.mentioned
            ? h.span
                .attr("aria-hidden", "true")
                .class(
                  "rail-only absolute -top-0.5 -inset-e-0.5 h-3.5 w-3.5 rounded-full ring-2 ring-[var(--bg)]",
                  row.mentioned ? "bg-[var(--mention)]" : "bg-[var(--accent)]",
                )
            : null,
        ),
        h.div.class("rail-fade min-w-0 flex-1").children(
          h.div.class("flex items-center gap-1.5").children(
            h.span
              .attr("dir", "auto")
              .class("truncate text-[15px]", unread ? "font-semibold" : "font-medium")
              .children(title),
            isBot ? BotBadge(h) : null,
            h.span.class("ms-auto shrink-0 ps-2 text-xs text-[var(--muted)]").children(rowTime(time, Date.now())),
          ),
          h.div
            .class("mt-0.5 flex items-center gap-1.5 text-sm")
            .children(
              preview(h, model, row),
              h.span
                .class("ms-auto flex shrink-0 items-center gap-1 ps-2")
                .children(
                  row.mentioned ? Badge(h, { tone: "mention", label: t("common.mentionsYou") }) : null,
                  row.type === "group"
                    ? row.unreadRooms > 0
                      ? Badge(h, { count: row.unreadRooms, label: t("home.roomsUnread", { count: row.unreadRooms }) })
                      : null
                    : row.unread
                      ? Badge(h, { count: 1, label: t("common.unread") })
                      : null,
                ),
            ),
        ),
      ),
  )
}

const HeaderLink = (
  h: H,
  o: { href: string; label: string; active: boolean; icon: View.Input<Message>; badge: number },
) =>
  h.a
    .attrs({ href: o.href, "aria-label": o.label, title: o.label, "aria-current": o.active ? "page" : undefined })
    .class(
      "rail-fade relative inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-2)] transition hover:bg-[var(--hover)] max-md:hidden",
      o.active && "bg-[var(--accent-soft)] text-[var(--accent)]",
    )
    .children(
      o.icon,
      o.badge > 0
        ? h.span
            .class(
              "absolute -top-0.5 -inset-e-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--accent-ink)] ring-2 ring-[var(--bg)]",
            )
            .children(String(o.badge))
        : null,
    )

export const HomeList = (h: H, model: Model) => {
  const q = model.ui.listFilter.trim().toLowerCase()
  const rows = model.store.home.filter((r) => q === "" || homeRowTitle(r).toLowerCase().includes(q))
  const inboxUnread = unreadInbox(model.store)
  const me = model.store.me
  return h.div.class("flex min-h-0 flex-1 flex-col").children(
    h.header.class("flex items-center gap-1 ps-6 pe-5 pt-5 pb-3 max-md:ps-5").children(
      // Desktop only: pin the list open, or let it shrink to the rail when a page opens.
      h.button
        .attrs({
          type: "button",
          "aria-label": model.ui.listPinned ? t("unpinList") : t("pinList"),
          title: model.ui.listPinned ? t("unpinList") : t("pinList"),
          "aria-pressed": model.ui.listPinned ? "true" : "false",
        })
        .on("click", Message.ToggledListPinned())
        .class(
          "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-90 max-md:hidden",
          model.ui.listPinned
            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
            : "text-[var(--ink-2)] hover:bg-[var(--hover)]",
        )
        .children(Icon(h, "sidebar", 19)),
      h.h1.class("rail-fade me-auto ps-1 text-2xl font-bold tracking-tight max-md:ps-0").children(t("tabs.chats")),
      // Desktop has no bottom bar (SPEC §10.3), so Inbox and Settings live here.
      HeaderLink(h, {
        href: AppRoute.Inbox.href(),
        label: inboxUnread > 0 ? t("withUnread", { label: t("tabs.inbox"), count: inboxUnread }) : t("tabs.inbox"),
        active: model.route._tag === "Inbox",
        icon: Icon(h, "bell", 19),
        badge: inboxUnread,
      }),
      HeaderLink(h, {
        href: AppRoute.Settings.href(),
        label: t("tabs.settings"),
        active: settingsRoute(model.route) !== null,
        icon: me ? PersonAvatar(h, model, me.person, { size: 24 }) : Icon(h, "user", 19),
        badge: 0,
      }),
      h.button
        .attrs({ type: "button", "aria-label": t("newWhat"), title: t("title.new") })
        .on("click", Message.ClickedNew({}))
        .class(
          "rail-fade inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--ink)] text-[var(--bg)] transition hover:opacity-90 active:scale-90",
        )
        .children(Icon(h, "plus", 18)),
    ),
    h.div.class("rail-fade px-4 pb-2").children(
      h.label
        .class("flex items-center gap-2 rounded-full bg-[var(--surface-2)] px-3.5 py-2 text-[var(--muted)]")
        .children(
          Icon(h, "search", 16),
          h.input
            .attrs({ type: "search", placeholder: t("home.find"), "aria-label": t("home.find") })
            .class("w-full bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--muted)]")
            .value(model.ui.listFilter)
            .on("input", ({ value }) => Message.ChangedListFilter({ value })),
        ),
    ),
    model.connection === "offline"
      ? h.p
          .attr("role", "status")
          .class("mx-4 mb-2 rounded-xl bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]")
          .children(t("home.reconnecting"))
      : null,
    h.nav
      .attr("aria-label", t("tabs.chats"))
      .class("min-h-0 flex-1 overflow-y-auto pb-2")
      .children(
        rows.length === 0
          ? h.p
              .class("px-6 py-10 text-center text-sm text-[var(--muted)]")
              .children(model.store.home.length === 0 ? t("home.empty") : t("home.noMatch"))
          : h.ul.class("flex flex-col gap-0.5").children(rows.map((row) => Row(h, model, row))),
      ),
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
          .class(
            "relative flex h-7 w-12 items-center justify-center rounded-full",
            o.active && "bg-[var(--accent-soft)]",
          )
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
