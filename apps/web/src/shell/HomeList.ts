import type { HomeRow } from "@nawah/contracts"
import { Avatar, Badge, BotBadge, colorFor, Icon } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../app/messages.ts"
import type { Model } from "../app/model.ts"
import { AppRoute, conversationHref, groupHref } from "../app/route.ts"
import {
  botDot,
  botStateWords,
  directory,
  openConversationId,
  pendingApprovalsFor,
  presenceOf,
  rowTime,
  whoOf,
} from "../app/select.ts"
import { sameId } from "../client/live.ts"

type H = Html.H<Message>

const rowTitle = (row: HomeRow) => {
  if (row.type === "group") return row.group.name
  const c = row.conversation
  if (c.kind === "group-chat") return c.title ?? "Group chat"
  return row.members.bots[0]?.bot.displayName ?? row.members.people[0]?.person.displayName ?? "Chat"
}

const RowAvatar = (h: H, model: Model, row: HomeRow) => {
  if (row.type === "group")
    return Avatar(h, { name: row.group.name, color: colorFor(row.group.name), shape: "square", size: 48 })
  const c = row.conversation
  const bot = row.members.bots[0]
  if (c.kind === "bot-chat" && bot)
    return Avatar(h, {
      name: bot.bot.displayName,
      color: "#4f46e5",
      bot: true,
      size: 48,
      dot: botDot(model.store, bot),
    })
  const person = row.members.people[0]
  if (c.kind === "chat" && person) {
    return Avatar(h, {
      name: person.person.displayName,
      color: person.person.avatarColor,
      size: 48,
      dot: presenceOf(model.store, person),
    })
  }
  return Avatar(h, { name: rowTitle(row), color: colorFor(rowTitle(row)), size: 48 })
}

const preview = (h: H, model: Model, row: HomeRow) => {
  const dir = directory(model.store)
  if (row.type === "group") {
    return h.span
      .class("truncate text-[var(--muted)]")
      .children(
        row.unreadRooms > 0
          ? `${row.unreadRooms} room${row.unreadRooms > 1 ? "s" : ""} with new messages`
          : "No new messages",
      )
  }
  const bot = row.members.bots[0]
  if (bot && pendingApprovalsFor(model.store, bot.bot.id).length > 0) {
    return h.span
      .class("truncate font-medium text-[var(--warn)]")
      .children(`● ${bot.bot.displayName} · waiting for your OK`)
  }
  const typing = Object.keys(model.store.typing[row.conversation.id] ?? {}).filter(
    (id) => !sameId(id, model.store.me?.person.id),
  )
  if (typing.length > 0) {
    return h.span
      .class("truncate text-[var(--accent)]")
      .children(`${whoOf(dir, typing[0]!).name.split(" ")[0]} is typing…`)
  }
  if (bot && model.store.botStatus[bot.bot.id]?.state === "working") {
    const s = model.store.botStatus[bot.bot.id]!
    return h.span.class("truncate text-[var(--accent)]").children(botStateWords(s.state, s.detail))
  }
  const m = row.lastMessage
  if (!m) return h.span.class("truncate text-[var(--muted)]").children("No messages yet")
  // Group chat rows carry no members (contract), so an unknown author shows the text alone.
  const author = sameId(m.authorId, model.store.me?.person.id) ? "You" : dir.get(m.authorId)?.name.split(" ")[0]
  const body = m.deletedAt ? "Message deleted" : m.body || (m.streaming ? "Writing…" : "")
  return h.span
    .class("truncate text-[var(--muted)]")
    .children(!author || (row.conversation.kind === "chat" && author !== "You") ? body : `${author}: ${body}`)
}

const isActive = (model: Model, row: HomeRow) => {
  const r = model.route
  if (row.type === "group") return (r._tag === "Group" || r._tag === "Room") && r.params.groupId === row.group.id
  return openConversationId(model) === row.conversation.id
}

const Row = (h: H, model: Model, row: HomeRow) => {
  const title = rowTitle(row)
  const href = row.type === "group" ? groupHref(row.group.id) : conversationHref(row.conversation.id)
  const unread = row.type === "group" ? row.unreadRooms > 0 : row.unread
  const time = row.type === "group" ? row.lastActivityAt : (row.lastMessage?.createdAt ?? row.conversation.createdAt)
  const isBot = row.type === "conversation" && row.conversation.kind === "bot-chat"
  const label = [
    title,
    isBot ? "Bot" : row.type === "group" ? "Group" : null,
    row.mentioned ? "mentions you" : null,
    row.type === "group" && row.unreadRooms > 0 ? `${row.unreadRooms} unread rooms` : unread ? "unread" : null,
  ]
    .filter(Boolean)
    .join(", ")
  return h.li.key(row.type === "group" ? row.group.id : row.conversation.id).children(
    h.a
      .attrs({ href, "aria-label": label, "aria-current": isActive(model, row) ? "page" : undefined })
      .class(
        "mx-2 flex items-center gap-3 rounded-2xl px-2.5 py-2 transition hover:bg-[var(--hover)]",
        isActive(model, row) && "bg-[var(--selected)] hover:bg-[var(--selected)]",
      )
      .children(
        RowAvatar(h, model, row),
        h.div
          .class("min-w-0 flex-1")
          .children(
            h.div
              .class("flex items-center gap-1.5")
              .children(
                h.span.class("truncate text-[15px]", unread ? "font-semibold" : "font-medium").children(title),
                isBot ? BotBadge(h) : null,
                h.span.class("ml-auto shrink-0 pl-2 text-xs text-[var(--muted)]").children(rowTime(time, Date.now())),
              ),
            h.div
              .class("mt-0.5 flex items-center gap-1.5 text-sm")
              .children(
                preview(h, model, row),
                h.span
                  .class("ml-auto flex shrink-0 items-center gap-1 pl-2")
                  .children(
                    row.mentioned ? Badge(h, { tone: "mention", label: "Mentions you" }) : null,
                    row.type === "group"
                      ? row.unreadRooms > 0
                        ? Badge(h, { count: row.unreadRooms, label: `${row.unreadRooms} rooms with unread messages` })
                        : null
                      : row.unread
                        ? Badge(h, { count: 1, label: "Unread" })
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
      "relative inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--hover)] max-md:hidden",
      o.active && "bg-[var(--accent-soft)] text-[var(--accent)]",
    )
    .children(
      o.icon,
      o.badge > 0
        ? h.span
            .class(
              "absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--accent-ink)] ring-2 ring-[var(--bg)]",
            )
            .children(String(o.badge))
        : null,
    )

export const HomeList = (h: H, model: Model) => {
  const q = model.ui.listFilter.trim().toLowerCase()
  const rows = model.store.home.filter((r) => q === "" || rowTitle(r).toLowerCase().includes(q))
  const inboxUnread = model.store.inbox.filter((i) => i.readAt === null).length
  const me = model.store.me
  return h.div.class("flex min-h-0 flex-1 flex-col").children(
    h.header.class("flex items-center gap-1 px-5 pt-5 pb-3").children(
      h.h1.class("mr-auto text-2xl font-bold tracking-tight").children("Chats"),
      // Desktop has no bottom bar (SPEC §10.3), so Inbox and Me live here.
      HeaderLink(h, {
        href: AppRoute.Inbox.href(),
        label: inboxUnread > 0 ? `Inbox, ${inboxUnread} unread` : "Inbox",
        active: model.route._tag === "Inbox",
        icon: Icon(h, "bell", 19),
        badge: inboxUnread,
      }),
      HeaderLink(h, {
        href: AppRoute.Me.href(),
        label: "Me",
        active: model.route._tag === "Me",
        icon: me
          ? Avatar(h, { name: me.person.displayName, color: me.person.avatarColor, size: 24 })
          : Icon(h, "user", 19),
        badge: 0,
      }),
      h.a
        .attrs({ href: AppRoute.New.href(), "aria-label": "New chat, group chat, Group or Bot", title: "New" })
        .class(
          "inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--ink)] text-[var(--bg)] hover:opacity-90",
        )
        .children(Icon(h, "plus", 18)),
    ),
    h.div.class("px-4 pb-2").children(
      h.label
        .class("flex items-center gap-2 rounded-full bg-[var(--surface-2)] px-3.5 py-2 text-[var(--muted)]")
        .children(
          Icon(h, "search", 16),
          h.input
            .attrs({ type: "search", placeholder: "Find a chat or Group", "aria-label": "Find a chat or Group" })
            .class("w-full bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--muted)]")
            .value(model.ui.listFilter)
            .on("input", ({ value }) => Message.ChangedListFilter({ value })),
        ),
    ),
    model.connection === "offline"
      ? h.p
          .attr("role", "status")
          .class("mx-4 mb-2 rounded-xl bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]")
          .children("Reconnecting…")
      : null,
    h.nav
      .attr("aria-label", "Chats")
      .class("min-h-0 flex-1 overflow-y-auto pb-2")
      .children(
        rows.length === 0
          ? h.p
              .class("px-6 py-10 text-center text-sm text-[var(--muted)]")
              .children(model.store.home.length === 0 ? "No chats yet. Start one with +." : "Nothing matches.")
          : h.ul.class("flex flex-col gap-0.5").children(rows.map((row) => Row(h, model, row))),
      ),
  )
}

export const BottomBar = (h: H, model: Model, unreadChats: number) => {
  const r = model.route._tag
  const inboxUnread = model.store.inbox.filter((i) => i.readAt === null).length
  const me = model.store.me
  const tab = (o: { href: string; label: string; active: boolean; icon: View.Input<Message>; badge: number }) =>
    h.a
      .attrs({
        href: o.href,
        "aria-current": o.active ? "page" : undefined,
        "aria-label": o.badge > 0 ? `${o.label}, ${o.badge} unread` : o.label,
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
                    "absolute -top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--accent-ink)] ring-2 ring-[var(--bg)]",
                  )
                  .children(String(o.badge))
              : null,
          ),
        o.label,
      )
  return h.nav
    .attr("aria-label", "Main")
    .class("flex shrink-0 border-t border-[var(--rule)] bg-[var(--bg)]")
    .children(
      tab({
        href: AppRoute.Home.href(),
        label: "Chats",
        active: r !== "Inbox" && r !== "Me",
        icon: Icon(h, "chat", 20),
        badge: unreadChats,
      }),
      tab({
        href: AppRoute.Inbox.href(),
        label: "Inbox",
        active: r === "Inbox",
        icon: Icon(h, "bell", 20),
        badge: inboxUnread,
      }),
      tab({
        href: AppRoute.Me.href(),
        label: "Me",
        active: r === "Me",
        icon: me
          ? Avatar(h, { name: me.person.displayName, color: me.person.avatarColor, size: 22 })
          : Icon(h, "user", 20),
        badge: 0,
      }),
    )
}
