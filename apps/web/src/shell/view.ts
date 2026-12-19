import { dirOf, locale, Toast } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../app/messages.ts"
import type { Model } from "../app/model.ts"
import { AppRoute, settingsRoute } from "../app/route.ts"
import { listOpen, openConversationId, roomsShown, unreadConversations } from "../app/select.ts"
import { AuthView, Celebration } from "../features/auth/view.ts"
import { ConversationPane, EmptyPane } from "../features/conversation/view.ts"
import { OpenListButton } from "../features/conversation/topbar.ts"
import { SheetView } from "../features/group/sheets.ts"
import { JoinView } from "../features/join/view.ts"
import { SettingsNav, SettingsView } from "../features/settings/view.ts"
import { NewDialog } from "../features/new/view.ts"
import { edgeBack, ThreadPanel } from "../features/thread/view.ts"
import { MembersPanel, SenderCard } from "../features/conversation/members.ts"
import { BotThreadsPage, BotThreadsSidebar, isBotThreads } from "../features/bot/chat.ts"
import { botOfChat } from "../features/bot/mode.ts"
import { BottomBar, HomeList } from "./HomeList.ts"
import { RoomsSidebar } from "./RoomsSidebar.ts"
import { t } from "../i18n.ts"

type H = Html.H<Message>

/** Which single pane a phone shows (SPEC §10.3: stacked screens). */
const mobilePane = (model: Model, multiRoom: boolean) => {
  // A threads-mode Bot chat shows its threads, start screen and open thread all in the main pane.
  if (isBotThreads(model, openConversationId(model))) return "main"
  if (model.ui.threadRootId) return "thread"
  switch (model.route._tag) {
    case "Home":
      return "list"
    case "Group":
      return multiRoom ? "rooms" : "main"
    // The Settings list is the card's second column; a Settings page is the main pane.
    case "Settings":
    case "Me":
      return "rooms"
    default:
      return "main"
  }
}

/** A column beside the chat list (rooms, Bot threads, Settings): COLUMN_WIDTH (desktop). */
const COLUMN = "flex min-h-0 w-70 shrink-0 flex-col"

const routeId = (route: Model["route"]) =>
  route._tag === "Conversation"
    ? route.params.conversationId
    : route._tag === "Group" || route._tag === "Room"
      ? route.params.groupId
      : null

/** One key per page: a chat, a Group, Settings. */
const pageKey = (model: Model) => {
  const r = model.route
  return r._tag === "Room" ? `room:${r.params.roomId}` : `${r._tag}:${routeId(r) ?? ""}`
}

const NotFoundPane = (h: H) =>
  h.div
    .class("relative flex flex-1 flex-col items-center justify-center gap-2 text-center")
    .children(
      h.div.class("open-list absolute top-2 start-3").children(OpenListButton(h, "pill", false)),
      h.h2.class("text-lg font-semibold").children(t("body.notFound")),
      h.p.class("text-sm text-[var(--muted)]").children(t("body.notFoundSub")),
      h.a
        .attr("href", AppRoute.Home.href())
        .class("text-sm font-semibold text-[var(--accent)]")
        .children(t("common.backToChats")),
    )

const Main = (h: H, model: Model, t3: boolean) => {
  const route = model.route
  if (model.ui.missing !== null && model.ui.missing === routeId(route)) return NotFoundPane(h)
  switch (route._tag) {
    case "Settings":
    case "SettingsPage":
    case "Me":
      return SettingsView(h, model, { t3 })
    case "Join":
      return JoinView(h, model, route.params.code)
    case "NotFound":
      return NotFoundPane(h)
    default: {
      const open = openConversationId(model)
      return open
        ? isBotThreads(model, open)
          ? BotThreadsPage(h, model, open)
          : ConversationPane(h, model, open)
        : EmptyPane(h)
    }
  }
}

export const view = (h: H, model: Model) => {
  if (model.boot === "checking") {
    return h.div
      .attr("role", "status")
      .class("flex h-full items-center justify-center text-sm text-[var(--muted)]")
      .children(t("starting"))
  }
  if (model.boot === "signed-out") return AuthView(h, model)
  if (model.auth.celebrate !== null) return Celebration(h, model.auth.celebrate)

  const t3 = model.t3
  const route = model.route
  const group = roomsShown(model)
  const multiRoom = group !== undefined
  const botThreads = isBotThreads(model, openConversationId(model))
  // A Settings page has its own Back; the Settings list keeps the bottom bar (in its column).
  const listLevel = route._tag === "Home"
  const settings = settingsRoute(route) !== null
  const unread = unreadConversations(model.store)
  const open = listOpen(model)
  // Pointer x from the inline-start edge: the list sits on the right in RTL.
  const fromStart = (x: number) => (dirOf(locale()) === "rtl" ? model.windowWidth - x : x)

  // The chat list and the edge that resizes it. Closed (wide screens, ⌘B) it is gone: no rail, no gap.
  const listPanes = [
    h.aside
      .attrs({ "aria-label": t("tabs.chats"), "data-pane": "list" })
      .class("sidebar relative z-20 flex min-h-0 shrink-0 flex-col")
      .style({ width: `${model.ui.listWidth}px` })
      .children(
        h.div
          .class(
            "sidebar-panel flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--surface)] max-md:border-e max-md:border-[var(--rule)]",
          )
          .children(HomeList(h, model), h.div.class("md:hidden").children(BottomBar(h, model, unread))),
      ),
    h.div
      .attrs({
        role: "separator",
        tabindex: "0",
        "aria-orientation": "vertical",
        "aria-label": t("resizeList"),
        "aria-valuenow": String(model.ui.listWidth),
        "aria-valuemin": "260",
        "aria-valuemax": "480",
      })
      .class(
        "relative z-20 -ms-1 w-2 shrink-0 cursor-col-resize hover:bg-[var(--accent-soft)] max-md:hidden",
        model.ui.dragging && "bg-[var(--accent-soft)]",
      )
      .on("pointerdown", Message.StartedListDrag())
      .on("keydown", (k) =>
        k.key === "ArrowLeft" || k.key === "ArrowRight"
          ? Message.DraggedListEdge({
              width: model.ui.listWidth + ((k.key === "ArrowRight") === (dirOf(locale()) === "ltr") ? 20 : -20),
            })
          : undefined,
      ),
  ]
  // The wallpaper fills the window behind every pane; pages that aren't a chat sit on one card over it (desktop).
  const plainPage = ["Settings", "SettingsPage", "Me", "Join"].includes(route._tag)
  // The chat list and a second column (if any) as one glass card (desktop); on the phone the card steps aside
  // (display: contents). With the list closed and no column there is no card, so the main pane takes the full width.
  // The first pane left on screen marks itself `data-list-closed`, which shows its button that reopens the list.
  const card = (side: View.Input<Message> | null) =>
    open || side !== null
      ? h.div
          .attrs({ "data-list-closed": open ? undefined : "" })
          .class("group-card enter-slide")
          .children(h.div.class("group-card-body").children(open ? listPanes : null, side))
      : null
  const columnHasToggle = !open && (multiRoom || botThreads || settings)
  return h.div.class("chat-wallpaper flex h-full min-h-0 flex-col").children(
    h.div
      .attr("data-show", mobilePane(model, multiRoom))
      .class("flex min-h-0 flex-1", (model.ui.dragging || model.ui.threadDrag) && "cursor-col-resize select-none")
      .children(
        // A Group open: the chat list and its rooms are one glass card, the Group's name atop the rooms column.
        // On the phone the card steps aside (display: contents) and the panes stack as before.
        multiRoom && group
          ? // A Group: its rooms beside the chat list.
            card(
              (model.mobile ? h.aside.onMount(edgeBack) : h.aside)
                .attrs({ "aria-label": t("groupRooms", { name: group.group.name }), "data-pane": "rooms" })
                .class(COLUMN, " max-md:bg-[var(--glass-bg)] max-md:backdrop-blur-xl")
                .children(RoomsSidebar(h, model, group)),
            )
          : botThreads
            ? // A threads-mode Bot chat: its threads beside the chat list (desktop; the phone shows them in the main pane).
              card(
                h.aside
                  .attrs({
                    "aria-label": t("botChat.threadsOf", {
                      name: botOfChat(model, openConversationId(model)!)?.bot.displayName ?? "",
                    }),
                    "data-pane": "rooms",
                  })
                  .class(COLUMN, " max-md:hidden")
                  .children(BotThreadsSidebar(h, model, openConversationId(model)!)),
              )
            : settings
              ? // Settings: its sections beside the chat list; the page is the card on the end side.
                card(
                  (model.mobile ? h.aside.onMount(edgeBack) : h.aside)
                    .attrs({ "aria-label": t("tabs.settings"), "data-pane": "rooms" })
                    .class(COLUMN, " max-md:bg-[var(--bg)]")
                    .children(
                      h.div.class("open-list px-3 pt-3").children(OpenListButton(h, "plain", false)),
                      SettingsNav(h, model),
                      settingsRoute(route)?.page === null
                        ? h.div.class("md:hidden").children(BottomBar(h, model, unread))
                        : null,
                    ),
                )
              : card(null),
        (model.mobile ? h.main.onMount(edgeBack) : h.main)
          .attrs({ "data-pane": "main", "data-list-closed": open || columnHasToggle ? undefined : "" })
          .class("flex min-h-0 min-w-0 flex-1 flex-col", plainPage && "page-card")
          .children(
            // Keyed by page, so each page fades up once as it opens; updates within a page don't replay it.
            h.div
              .key(pageKey(model))
              .class("enter-rise flex min-h-0 min-w-0 flex-1 flex-col")
              .children(Main(h, model, t3)),
            listLevel ? h.div.class("md:hidden").children(BottomBar(h, model, unread)) : null,
          ),
        model.ui.threadRootId && !botThreads ? ThreadPanel(h, model, model.ui.threadRootId) : null,
        MembersPanel(h, model),
        SenderCard(h, model),
      ),
    // While dragging the list edge, one overlay follows the pointer anywhere on the page.
    model.ui.dragging
      ? h.div
          .class("fixed inset-0 z-50 cursor-col-resize")
          .on("pointermove", ({ x }) => Message.DraggedListEdge({ width: fromStart(x) }))
          .on("pointerup", Message.EndedListDrag())
      : model.ui.threadDrag
        ? h.div
            .attr("data-drag-overlay", "")
            .class("fixed inset-0 z-50 cursor-col-resize")
            .on("pointermove", ({ x }) => Message.DraggedThreadEdge({ x: fromStart(x) }))
            .on("pointerup", Message.EndedThreadDrag())
        : null,
    // The sidebar's glass (backdrop-filter) clips its menus' own click-away layer to the sidebar, so a click on the
    // rest of the window closes them here, under the sidebar (z-20).
    model.ui.listKindMenu || model.ui.accountMenu
      ? h.div
          .attrs({ "aria-hidden": "true", "data-menu-scrim": "" })
          .class("fixed inset-0 z-[15]")
          .on("click", model.ui.listKindMenu ? Message.ToggledListKindMenu() : Message.ClosedAccountMenu())
      : null,
    SheetView(h, model),
    NewDialog(h, model),
    model.ui.toast
      ? Toast(h, {
          text: model.ui.toast.text,
          onClose: Message.ClickedDismissToast(),
          ...(model.ui.toast.invite
            ? {
                action: {
                  label: t("group.inviteLink"),
                  on: Message.ClickedToastInvite({ groupId: model.ui.toast.invite }),
                },
              }
            : {}),
        })
      : null,
  )
}
