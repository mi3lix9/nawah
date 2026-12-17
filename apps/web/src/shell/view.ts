import { dirOf, locale, Toast } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../app/messages.ts"
import type { Model } from "../app/model.ts"
import { AppRoute } from "../app/route.ts"
import { openConversationId, roomsShown, unreadConversations } from "../app/select.ts"
import { AuthView } from "../features/auth/view.ts"
import { ConversationPane, EmptyPane } from "../features/conversation/view.ts"
import { SheetView } from "../features/group/sheets.ts"
import { InboxView } from "../features/inbox/view.ts"
import { JoinView } from "../features/join/view.ts"
import { SettingsView } from "../features/settings/view.ts"
import { NewDialog } from "../features/new/view.ts"
import { ThreadPanel } from "../features/thread/view.ts"
import { BottomBar, HomeList } from "./HomeList.ts"
import { RoomsSidebar } from "./RoomsSidebar.ts"
import { t } from "../i18n.ts"

type H = Html.H<Message>

/** Which single pane a phone shows (SPEC §10.3: stacked screens). */
const mobilePane = (model: Model, multiRoom: boolean) => {
  if (model.ui.threadRootId) return "thread"
  switch (model.route._tag) {
    case "Home":
      return "list"
    case "Group":
      return multiRoom ? "rooms" : "main"
    default:
      return "main"
  }
}

const routeId = (route: Model["route"]) =>
  route._tag === "Conversation"
    ? route.params.conversationId
    : route._tag === "Group" || route._tag === "Room"
      ? route.params.groupId
      : null

const NotFoundPane = (h: H) =>
  h.div
    .class("flex flex-1 flex-col items-center justify-center gap-2 text-center")
    .children(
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
    case "Inbox":
      return InboxView(h, model)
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
      return open ? ConversationPane(h, model, open) : EmptyPane(h)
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

  const t3 = model.t3
  const route = model.route
  const group = roomsShown(model)
  const multiRoom = group !== undefined
  // A Settings page has its own Back; the Settings list keeps the bottom bar.
  const listLevel = route._tag === "Home" || route._tag === "Inbox" || route._tag === "Settings" || route._tag === "Me"
  const unread = unreadConversations(model.store)
  // Pointer x from the inline-start edge: the list sits on the right in RTL.
  const fromStart = (x: number) => (dirOf(locale()) === "rtl" ? model.windowWidth - x : x)

  return h.div.class("flex h-full min-h-0 flex-col").children(
    h.div
      .attr("data-show", mobilePane(model, multiRoom))
      .class("flex min-h-0 flex-1", (model.ui.dragging || model.ui.threadDrag) && "cursor-col-resize select-none")
      .children(
        h.aside
          .attrs({ "aria-label": t("tabs.chats"), "data-pane": "list" })
          .class("flex min-h-0 shrink-0 flex-col border-e border-[var(--rule)] bg-[var(--bg)]")
          .style({ width: `${model.ui.listWidth}px` })
          .children(HomeList(h, model), h.div.class("md:hidden").children(BottomBar(h, model, unread))),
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
            "-ms-1 w-2 shrink-0 cursor-col-resize hover:bg-[var(--accent-soft)] max-md:hidden",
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
        multiRoom && group
          ? h.aside
              .attrs({ "aria-label": t("groupRooms", { name: group.group.name }), "data-pane": "rooms" })
              .class("flex min-h-0 w-64 shrink-0 flex-col border-e border-[var(--rule)] bg-[var(--surface)]")
              .children(RoomsSidebar(h, model, group))
          : null,
        h.main
          .attr("data-pane", "main")
          .class("flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--bg)]")
          .children(
            Main(h, model, t3),
            listLevel ? h.div.class("md:hidden").children(BottomBar(h, model, unread)) : null,
          ),
        model.ui.threadRootId ? ThreadPanel(h, model, model.ui.threadRootId) : null,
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
    SheetView(h, model),
    NewDialog(h, model),
    model.ui.toast ? Toast(h, { text: model.ui.toast.text, onClose: Message.ClickedDismissToast() }) : null,
  )
}
