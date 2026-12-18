// Threads beyond one thread's replies: the header's Threads list, a Room's threads in the rooms sidebar,
// and the thread panel's menu (Close / Reopen / Rename / Delete) with its closed banner. Discord-style.
import type { Message as ChatMessage, RoomWithUnread } from "@nawah/contracts"
import type { GroupView } from "@nawah/client"
import { rowTime, threadIsUnread } from "@nawah/client"
import { Button, ContextMenu, type ContextMenuItem, Icon, IconButton, Menu, MenuItem } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { rootOf, threadName } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { canModerateThread, SIDEBAR_LOAD, SIDEBAR_THREADS, threadsOf } from "./update.ts"

type H = Html.H<Message>

/** Only a thread I follow counts as unread (Discord-style). */
const unread = (model: Model, root: ChatMessage) => threadIsUnread(model.store, root.id)

/** A click anywhere outside closes a popover; it sits under the popover, over the page. */
const Backdrop = (h: H, close: Message) =>
  h.button
    .attrs({ type: "button", tabindex: "-1", "aria-hidden": "true" })
    .class("fixed inset-0 z-20 cursor-default")
    .on("click", close)

// ---- header -------------------------------------------------------------------

/** The header's Threads button, with a dot while a thread here has unread replies. */
export const ThreadsButton = (h: H, model: Model, conversationId: string) => {
  const open = model.ui.threadsPanel?.conversationId === conversationId
  const fresh = threadsOf(model, conversationId, false).some((m) => unread(model, m))
  return h.span.class("relative inline-flex").children(
    IconButton(h, { label: t("threads.title"), icon: "thread" })
      .attrs({ "aria-expanded": open ? "true" : "false", "aria-haspopup": "dialog" })
      .class(open && "bg-[var(--hover)] text-[var(--ink)]")
      .on("click", Message.ClickedThreadsButton({ conversationId })),
    fresh
      ? h.span
          .attr("aria-hidden", "true")
          .class(
            "pointer-events-none absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--accent)] ring-2 ring-[var(--bg)]",
          )
      : null,
  )
}

const ThreadRow = (h: H, model: Model, root: ChatMessage) => {
  const fresh = unread(model, root)
  const when = root.lastReplyAt ?? root.createdAt
  return h.li.key(root.id).children(
    h.button
      .attrs({
        type: "button",
        "aria-current": model.ui.threadRootId === root.id ? "true" : undefined,
        "aria-label": [threadName(root), fresh ? t("common.unread") : null].filter(Boolean).join(", "),
      })
      .class(
        "relative flex w-full items-start gap-3 rounded-md px-2 py-2 text-start hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]",
        model.ui.threadRootId === root.id && "bg-[var(--selected)]",
      )
      .on("click", Message.ClickedThreadRow({ groupId: null, roomId: null, rootId: root.id }))
      .children(
        h.span
          .class(
            "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--muted)]",
          )
          .children(Icon(h, root.threadClosedAt === null ? "thread" : "lock", 16)),
        h.span.class("min-w-0 flex-1").children(
          h.span
            .attr("dir", "auto")
            .class(
              "block truncate text-sm",
              fresh ? "font-semibold text-[var(--ink)]" : "font-medium text-[var(--ink-2)]",
            )
            .children(threadName(root) || t("title.thread")),
          h.span
            .class("block truncate text-xs text-[var(--muted)]")
            .children(`${t("replies.count", { count: root.replyCount })} · ${rowTime(when, Date.now())}`),
        ),
        fresh
          ? h.span.attr("aria-hidden", "true").class("mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]")
          : null,
      ),
  )
}

/** The Threads list under the header's Threads button: Active / Closed, a search, newest reply first. */
export const ThreadsPopover = (h: H, model: Model, conversationId: string, roomName: string | null) => {
  const p = model.ui.threadsPanel
  if (!p || p.conversationId !== conversationId) return null
  const loaded = model.store.threadLists[conversationId] !== undefined
  // A Bot chat's threads are never closed: no Active / Closed tabs there, just every thread.
  const bot = model.store.conversations[conversationId]?.conversation.kind === "bot-chat"
  const closed = !bot && p.closed
  const rows = threadsOf(model, conversationId, closed, p.query)
  const empty =
    p.query.trim() !== ""
      ? t("threads.noMatch", { query: p.query.trim() })
      : closed
        ? t("threads.noneClosed")
        : t("threads.none")
  const tab = (closed: boolean, label: string) =>
    h.button
      .attrs({ type: "button", role: "tab", "aria-selected": p.closed === closed ? "true" : "false" })
      .class(
        "h-7 flex-1 rounded-md text-xs font-medium transition",
        p.closed === closed
          ? "bg-[var(--bg)] text-[var(--ink)] shadow-xs"
          : "text-[var(--muted)] hover:text-[var(--ink)]",
      )
      .on("click", Message.PickedThreadsTab({ closed }))
      .children(label)
  return [
    Backdrop(h, Message.ClosedThreadsPanel()),
    h.div
      .attrs({ role: "dialog", "aria-label": roomName ? t("threads.in", { room: roomName }) : t("threads.title") })
      .class(
        "absolute end-0 top-full z-30 mt-2 flex max-h-[min(560px,70vh)] w-[380px] flex-col overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--bg)] text-[var(--ink)] shadow-[var(--shadow)]",
        "max-md:fixed max-md:inset-x-3 max-md:top-14 max-md:w-auto",
      )
      .children(
        h.div.class("flex items-center gap-2 px-3 pt-3").children(
          h.span.class("text-[var(--muted)]").children(Icon(h, "thread", 18)),
          h.h3
            .attr("dir", "auto")
            .class("min-w-0 flex-1 truncate text-sm font-semibold")
            .children(roomName ? t("threads.in", { room: roomName }) : t("threads.title")),
          h.button
            .attrs({ type: "button" })
            .class(
              "inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]",
            )
            .on("click", Message.ClickedStartThread({ conversationId }))
            .children(Icon(h, "plus", 14), t("header.newThread")),
          IconButton(h, { label: t("common.close"), icon: "close", size: 16 })
            .class("h-7 w-7")
            .on("click", Message.ClosedThreadsPanel()),
        ),
        h.div.class("flex flex-col gap-2 border-b border-[var(--rule)] p-3").children(
          bot
            ? null
            : h.div
                .attr("role", "tablist")
                .class("flex gap-1 rounded-lg bg-[var(--surface-2)] p-1")
                .children(tab(false, t("threads.active")), tab(true, t("threads.closed"))),
          h.label.class("relative block").children(
            h.span
              .class("pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]")
              .children(Icon(h, "search", 15)),
            h.input
              .attrs({
                type: "search",
                "aria-label": t("threads.search"),
                placeholder: t("threads.search"),
                dir: "auto",
              })
              .class(
                "h-8 w-full rounded-md border border-[var(--rule)] bg-[var(--bg)] ps-9 pe-2 text-sm shadow-xs outline-none placeholder:text-[var(--muted)] focus:border-[var(--ring,var(--accent))]",
              )
              .value(p.query)
              .on("input", ({ value }) => Message.ChangedThreadsQuery({ value })),
          ),
        ),
        h.div
          .class("min-h-0 flex-1 overflow-y-auto p-1")
          .children(
            !loaded
              ? h.p.attr("role", "status").class("p-4 text-sm text-[var(--muted)]").children(t("common.loading"))
              : rows.length === 0
                ? h.p.class("px-4 py-8 text-center text-sm text-[var(--muted)]").children(empty)
                : h.ul.attr("aria-label", t("threads.title")).children(rows.map((m) => ThreadRow(h, model, m))),
          ),
      ),
  ]
}

/** The header's Threads button and its list, anchored together; first in the header's icon row. */
export const ThreadsControl = (h: H, model: Model, conversationId: string, roomName: string | null) =>
  h.div
    .class("relative flex")
    .children(ThreadsButton(h, model, conversationId), ThreadsPopover(h, model, conversationId, roomName))

// ---- rooms sidebar ---------------------------------------------------------------

/** One elbow of the tree: the line comes down from the Room's "#", then turns toward the thread. */
const Connector = (h: H, last: boolean) => [
  h.span
    .attr("aria-hidden", "true")
    .class(
      "pointer-events-none absolute start-[27px] top-0 h-1/2 w-3 rounded-es-[7px] border-s border-b border-[var(--rule-strong)]",
    ),
  last
    ? null
    : h.span
        .attr("aria-hidden", "true")
        .class("pointer-events-none absolute start-[27px] top-1/2 bottom-0 border-s border-[var(--rule-strong)]"),
]

/**
 * A sidebar thread's right-click / long-press menu: Open, Mark as read, Leave, and Close / Delete for who may. A Bot
 * chat's drawer (`bot`) has Rename in place of Close: its threads are never closed.
 */
export const ThreadContextMenu = (
  h: H,
  model: Model,
  m: ChatMessage,
  open: Message,
  view: Parameters<typeof ContextMenu<Message>>[1]["view"],
  bot = false,
) => {
  const mod = canModerateThread(model, m)
  const items = (
    [
      { value: "open", label: t("ctx.open"), icon: "thread" },
      unread(model, m) ? { value: "read", label: t("ctx.markRead"), icon: "check" } : null,
      bot ? { value: "rename", label: t("thread.rename"), icon: "edit" } : null,
      { value: "leave", label: t("threads.unfollow"), icon: "bell" },
      mod && !bot ? { value: "close", label: t("threads.close"), icon: "lock", separated: true } : null,
      mod ? { value: "delete", label: t("threads.delete"), icon: "trash", danger: true } : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  return ContextMenu(h, {
    key: `thread-${m.id}`,
    label: t("threads.menu"),
    open: model.ui.rowMenu === m.id,
    items,
    onOpen: Message.OpenedRowMenu({ id: m.id }),
    onClose: Message.ClosedRowMenu(),
    onPick: (v) =>
      v === "open"
        ? open
        : v === "read"
          ? Message.ClickedMarkThreadRead({ rootId: m.id })
          : v === "rename"
            ? Message.ClickedRenameThread({ rootId: m.id })
            : v === "leave"
              ? Message.ClickedFollowThread({ on: false, rootId: m.id })
              : v === "close"
                ? Message.ClickedSetThreadClosed({ closed: true, rootId: m.id })
                : v === "delete"
                  ? Message.ClickedDeleteThread({ rootId: m.id })
                  : undefined,
    view,
  })
}

/**
 * The open threads I follow under their Room in the rooms sidebar: newest first, the rest behind "N more".
 * Closed ones and ones I don't follow hide (they stay in the header's Threads list).
 */
export const SidebarThreads = (h: H, model: Model, view: GroupView, r: RoomWithUnread) => {
  const all = threadsOf(model, r.room.conversationId, false).filter((m) => model.store.threadSubscribed[m.id] === true)
  if (all.length === 0) return null
  const shown = all.slice(0, SIDEBAR_THREADS)
  const rest = all.length - shown.length
  // The sidebar loads one page of SIDEBAR_LOAD; beyond it the count is "20+" until the Threads list loads more.
  const capped = all.length >= SIDEBAR_LOAD && model.ui.threadsPanel?.conversationId !== r.room.conversationId
  return (
    h.ul
      .attr("aria-label", t("threads.of", { room: r.room.name }))
      // A small gap under the room, and between threads, so a highlighted one doesn't touch its neighbours.
      .class("mt-1 mb-0.5")
      .children(
        shown.map((m, i) => {
          const fresh = unread(model, m)
          const current = model.ui.threadRootId === m.id
          const open = Message.ClickedThreadRow({ groupId: view.group.id, roomId: r.room.id, rootId: m.id })
          return ThreadContextMenu(h, model, m, open, (cm, popup) =>
            h.li
              .key(m.id)
              .class("relative py-px")
              .children(
                Connector(h, i === shown.length - 1 && rest === 0),
                cm.contextTrigger(h.div.attr("tabindex", "-1").class("outline-none")).children(
                  h.button
                    .attrs({
                      type: "button",
                      "aria-current": current ? "true" : undefined,
                      "aria-label": [threadName(m), fresh ? t("common.unread") : null].filter(Boolean).join(", "),
                    })
                    .class(
                      "me-2 ms-[44px] flex w-[calc(100%-52px)] items-center rounded-lg px-2 py-1 text-start text-[14px] transition hover:bg-[var(--hover)]",
                      current && "bg-[var(--selected)] hover:bg-[var(--selected)]",
                      fresh && "font-semibold",
                      fresh || current ? "text-[var(--ink)]" : "text-[var(--muted)]",
                    )
                    .on("click", open)
                    .children(
                      h.span
                        .attr("dir", "auto")
                        .class("min-w-0 flex-1 truncate")
                        .children(threadName(m) || t("title.thread")),
                      fresh
                        ? h.span
                            .attr("aria-hidden", "true")
                            .class("ms-2 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]")
                        : null,
                    ),
                ),
                popup,
              ),
          )
        }),
        rest > 0
          ? h.li
              .key("more")
              .class("relative py-px")
              .children(
                Connector(h, true),
                h.button
                  .attr("type", "button")
                  .class(
                    "me-2 ms-[44px] flex w-[calc(100%-52px)] items-center rounded-lg px-2 py-1 text-start text-xs text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]",
                  )
                  .on(
                    "click",
                    Message.ClickedMoreThreads({
                      groupId: view.group.id,
                      roomId: r.room.id,
                      conversationId: r.room.conversationId,
                    }),
                  )
                  .children(t("threads.more", { count: capped ? `${rest}+` : rest })),
              )
          : null,
      )
  )
}

// ---- thread panel -----------------------------------------------------------------

/**
 * The thread panel's "…": Rename for any member; Close / Reopen and Delete for the starter or a Group admin. A Bot
 * chat's threads are never closed (server: ThreadService.setClosed), so no Close / Reopen there.
 */
export const ThreadMenuButton = (h: H, model: Model) => {
  const root = rootOf(model)
  if (!root || root.threadRootId !== null) return null
  const isThread = root.lastReplyAt !== null
  const mod = isThread && canModerateThread(model, root)
  const closed = root.threadClosedAt !== null
  const closable = mod && model.store.conversations[root.conversationId]?.conversation.kind !== "bot-chat"
  const following = model.store.threadSubscribed[root.id] === true
  return h.div.class("relative").children(
    IconButton(h, { label: t("threads.menu"), icon: "more" })
      .attrs({ "aria-expanded": model.ui.threadMenu ? "true" : "false", "aria-haspopup": "menu" })
      .class(model.ui.threadMenu && "bg-[var(--hover)]")
      .on("click", Message.ToggledThreadMenu()),
    model.ui.threadMenu
      ? [
          Backdrop(h, Message.ToggledThreadMenu()),
          Menu(h, t("threads.menu"))
            .class("absolute end-0 top-full mt-1")
            .children(
              isThread
                ? MenuItem(h, { label: following ? t("threads.unfollow") : t("threads.follow"), icon: "bell" }).on(
                    "click",
                    Message.ClickedFollowThread({ on: !following }),
                  )
                : null,
              MenuItem(h, { label: t("thread.rename"), icon: "edit" }).on("click", Message.ClickedRenameThread({})),
              closable
                ? MenuItem(h, {
                    label: closed ? t("threads.reopenThread") : t("threads.close"),
                    icon: closed ? "thread" : "lock",
                  }).on("click", Message.ClickedSetThreadClosed({ closed: !closed }))
                : null,
              mod ? h.div.attr("role", "separator").class("-mx-1 my-1 h-px bg-[var(--rule)]") : null,
              mod
                ? MenuItem(h, { label: t("threads.delete"), icon: "trash", danger: true }).on(
                    "click",
                    Message.ClickedDeleteThread({}),
                  )
                : null,
            ),
        ]
      : null,
  )
}

/**
 * Above the replies of a closed thread. Reopen shows only to who may reopen it.
 * The slot is always there, so closing a thread doesn't shift (and remount) the composer below.
 */
export const ClosedBanner = (h: H, model: Model) => {
  const root = rootOf(model)
  const slot = h.div.attr("data-thread-banner", "")
  if (!root || root.threadClosedAt === null) return slot
  return slot
    .attr("role", "status")
    .class(
      "flex items-center gap-2 border-b border-[var(--rule)] bg-[var(--surface-2)] px-4 py-2 text-sm text-[var(--ink-2)]",
    )
    .children(
      h.span.class("text-[var(--muted)]").children(Icon(h, "lock", 16)),
      h.span.class("min-w-0 flex-1").children(t("threads.closedBanner")),
      canModerateThread(model, root)
        ? Button(h, "secondary")
            .class("h-7 px-3 text-xs")
            .on("click", Message.ClickedSetThreadClosed({ closed: false }))
            .children(t("threads.reopen"))
        : null,
    )
}

/** The Delete thread confirm, inside the app's Sheet. */
export const DeleteThreadConfirm = (h: H, rootId: string) =>
  h.div.class("flex flex-col gap-4 p-5").children(
    h.p.class("text-sm text-[var(--ink-2)]").children(t("threads.deleteBody")),
    h.div.class("flex justify-end gap-2").children(
      Button(h, "ghost").on("click", Message.ClosedSheet()).children(t("common.cancel")),
      Button(h, "danger")
        .on("click", Message.ConfirmedDeleteThread({ rootId }))
        .children(Icon(h, "trash", 16), t("threads.delete")),
    ),
  )
