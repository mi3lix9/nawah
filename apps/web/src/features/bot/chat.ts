import { botStateFor } from "@nawah/client"
// A Bot chat in "threads" mode, laid out like a Group with rooms (and ChatGPT's chat list): a threads pane beside
// the page, the open thread full width, a start screen with the composer when none is open. Plus the Chat mode
// picker for Bot settings.
import type { BotWithStatus, ChatMode } from "@nawah/contracts"
import { rowTime, sameId } from "@nawah/client"
import { BotBadge, Button, Icon, IconButton } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { AppRoute } from "../../app/route.ts"
import { Busy, type Model } from "../../app/model.ts"
import { botStateWords, runningTurn, threadName } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { Composer, PendingRow } from "../conversation/view.ts"
import { BackPill, ChatTitle, OpenListButton, openThreadName, ThreadCrumb, TopBar } from "../conversation/topbar.ts"
import { pendingIn } from "../conversation/update.ts"
import { BotAvatar } from "../group/photo.ts"
import { ThreadContextMenu, ThreadMenuButton } from "../thread/threads.ts"
import { ThreadPanel } from "../thread/view.ts"
import { botOfChat, botThreadRows, chatModeOf, type ThreadState } from "./mode.ts"
import { NeedsYouStrip, runsOn } from "./view.ts"
import { BotChatRunner } from "./access.ts"

type H = Html.H<Message>

/** A threads-mode Bot chat: the shell shows its threads pane and this page instead of the plain conversation. */
export const isBotThreads = (model: Model, conversationId: string | null) =>
  conversationId !== null && chatModeOf(model, conversationId) === "threads"

// ---- threads list ------------------------------------------------------------------

const StateMark = (h: H, state: ThreadState, unread: boolean) => {
  const slot = h.span.class("flex h-5 w-5 shrink-0 items-center justify-center")
  switch (state) {
    case "working":
      return slot
        .attrs({ title: t("botChat.working"), "data-state": "working" })
        .children(
          h.span.class(
            "h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent motion-reduce:animate-none",
          ),
        )
    case "needs-you":
      return slot
        .attrs({ title: t("botChat.needsYou"), "data-state": "needs-you" })
        .class("text-[var(--warn)]")
        .children(Icon(h, "hand", 15))
    case "waiting":
      return slot
        .attrs({ title: t("botChat.waiting"), "data-state": "waiting" })
        .class("text-[var(--muted)]")
        .children(Icon(h, "clock", 14))
    default:
      return slot.children(
        unread ? h.span.attr("aria-hidden", "true").class("h-2 w-2 rounded-full bg-[var(--accent)]") : null,
      )
  }
}

const stateWords = (state: ThreadState) =>
  state === "working"
    ? t("botChat.working")
    : state === "needs-you"
      ? t("botChat.needsYou")
      : state === "waiting"
        ? t("botChat.waiting")
        : null

/**
 * Search and rows (a Bot's threads are all open, no tabs): in the threads pane, on a phone's start screen, and in its
 * drawer, where a long-press on a thread (`menus`) has Rename, Leave and Delete: the drawer replaced the header's "…".
 */
export const BotThreadList = (h: H, model: Model, conversationId: string, menus = false) => {
  const { query } = model.ui.botThreads
  const rows = botThreadRows(model, conversationId, query)
  const loaded = model.store.threadLists[conversationId] !== undefined || rows.length > 0
  const now = Date.now()
  const empty = query.trim() !== "" ? t("threads.noMatch", { query: query.trim() }) : null
  return h.div.class("flex min-h-0 flex-1 flex-col").children(
    h.div.class("flex flex-col gap-2 px-3 pb-2").children(
      h.label.class("relative block").children(
        h.span
          .class("pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]")
          .children(Icon(h, "search", 15)),
        h.input
          .attrs({
            type: "search",
            "aria-label": t("threads.search"),
            placeholder: t("threads.search"),
            // Empty, dir=auto is LTR and the padding lands on the wrong side in RTL: follow the page until typed.
            dir: query === "" ? undefined : "auto",
          })
          .class(
            "h-8 w-full rounded-md border border-[var(--rule)] bg-[var(--bg)] ps-9 pe-2 text-sm shadow-xs outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)]",
          )
          .value(query)
          .on("input", ({ value }) => Message.ChangedBotThreadsQuery({ value })),
      ),
    ),
    h.div.class("min-h-0 flex-1 overflow-y-auto px-2 pb-2").children(
      !loaded
        ? h.p.attr("role", "status").class("p-4 text-sm text-[var(--muted)]").children(t("common.loading"))
        : rows.length === 0
          ? // No threads at all says nothing: the start screen and the composer already invite the first one.
            empty === null
            ? null
            : h.p.class("px-4 py-8 text-center text-sm text-[var(--muted)]").children(empty)
          : h.ul.attr("aria-label", t("threads.title")).children(
              rows.map(({ root, state }) => {
                const current = model.ui.threadRootId === root.id
                const unread = model.store.threadUnread[root.id] === true
                const words = stateWords(state)
                const name = threadName(root) || t("title.thread")
                const open = Message.ClickedBotThread({ rootId: root.id })
                const button = h.button
                  .attrs({
                    type: "button",
                    "aria-current": current ? "true" : undefined,
                    "aria-label": [name, words, unread ? t("common.unread") : null].filter(Boolean).join(", "),
                  })
                  .class(
                    "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start transition hover:bg-[var(--hover)]",
                    current && "bg-[var(--selected)] hover:bg-[var(--selected)]",
                  )
                  .on("click", open)
                  .children(
                    StateMark(h, state, unread),
                    h.span.class("min-w-0 flex-1").children(
                      h.span
                        .attr("dir", "auto")
                        .class(
                          "block truncate text-[14px]",
                          unread || current ? "font-semibold text-[var(--ink)]" : "text-[var(--ink-2)]",
                        )
                        .children(name),
                      h.span
                        .class(
                          "block truncate text-xs",
                          state === "needs-you" ? "text-[var(--warn)]" : "text-[var(--muted)]",
                        )
                        .children(
                          [words, rowTime(root.lastReplyAt ?? root.createdAt, now)].filter(Boolean).join(" · "),
                        ),
                    ),
                  )
                // A message the Bot hasn't answered yet isn't a thread: nothing to rename or delete.
                return menus && root.lastReplyAt !== null
                  ? ThreadContextMenu(
                      h,
                      model,
                      root,
                      open,
                      (cm, popup) =>
                        h.li
                          .key(root.id)
                          .children(
                            cm.contextTrigger(h.div.attr("tabindex", "-1").class("outline-none")).children(button),
                            popup,
                          ),
                      true,
                    )
                  : h.li.key(root.id).children(button)
              }),
            ),
    ),
  )
}

const NewThreadButton = (h: H, model: Model) =>
  h.button
    .attrs({ type: "button", "aria-current": model.ui.threadRootId === null ? "page" : undefined })
    .class(
      "mx-3 mt-1 mb-3 flex items-center gap-2 rounded-lg border border-[var(--rule)] bg-[var(--bg)] px-3 py-2 text-sm font-medium shadow-xs transition hover:bg-[var(--hover)]",
      model.ui.threadRootId === null && "border-[var(--accent)] text-[var(--accent)]",
    )
    .on("click", Message.ClickedNewThread())
    .children(Icon(h, "plus", 16), t("header.newThread"))

/** Phone: the header's threads button (in place of a thread's "…"), Telegram's topics; opens the threads drawer. */
const DrawerButton = (h: H, model: Model) =>
  // A round capsule of its own, like Back.
  h.button
    .attrs({
      type: "button",
      "aria-label": t("threads.title"),
      title: t("threads.title"),
      "aria-haspopup": "dialog",
      "aria-expanded": model.ui.botDrawer ? "true" : "false",
    })
    .class("glass-pill flex w-12 shrink-0 items-center justify-center text-[var(--ink)] md:hidden")
    .on("click", Message.ToggledBotDrawer())
    .children(Icon(h, "sidebar", 20))

/** Phone: the threads, sliding in from the end edge over the thread (Telegram's topics); New thread on top. */
const ThreadsDrawer = (h: H, model: Model, conversationId: string, b: BotWithStatus) =>
  !model.ui.botDrawer
    ? null
    : h.div.class("fixed inset-0 z-40 md:hidden").children(
        h.button
          .attrs({ type: "button", tabindex: "-1", "aria-hidden": "true" })
          .class("absolute inset-0 cursor-default bg-black/40")
          .on("click", Message.ToggledBotDrawer()),
        h.div
          .attrs({
            role: "dialog",
            "aria-modal": "true",
            "aria-label": t("botChat.threadsOf", { name: b.bot.displayName }),
          })
          .class(
            "drawer-end absolute inset-y-0 end-0 flex w-[85%] max-w-sm flex-col bg-[var(--bg)] pt-2 shadow-[var(--shadow)]",
          )
          .children(
            h.header.class("flex items-center gap-2 px-3 pt-1 pb-3").children(
              h.div.class("min-w-0 flex-1").children(BotTitle(h, model, b, 40)),
              IconButton(h, { label: t("header.newThread"), icon: "plus", size: 18 })
                .class("h-10 w-10")
                .on("click", Message.ClickedNewThread()),
            ),
            BotThreadList(h, model, conversationId, true),
          ),
      )

/** The Bot in a header, as any chat's title: its photo and state; a tap opens its settings (mine) or its profile. */
const BotTitle = (h: H, model: Model, b: BotWithStatus, size: number) => {
  const status = botStateFor(model.store, b.bot.id) ?? b.status
  const mine = sameId(b.bot.ownerId, model.store.me?.person.id)
  return ChatTitle(h, {
    // Like a person's photo in a header: the state is the dot, no ring.
    avatar: BotAvatar(h, model, b.bot, { size, dot: status.state }),
    name: b.bot.displayName,
    after: BotBadge(h),
    sub: botStateWords(status.state, status.detail),
    live: true,
    label: mine ? t("title.botSettings") : t("profile.title"),
    onClick: mine ? Message.ClickedBotSettings({ botId: b.bot.id }) : Message.ClickedProfile({ memberId: b.bot.id }),
  })
}

/** The threads pane beside the page (desktop), like a Group's rooms sidebar. */
export const BotThreadsSidebar = (h: H, model: Model, conversationId: string) => {
  const b = botOfChat(model, conversationId)
  if (!b) return null
  return h.div.class("flex min-h-0 flex-1 flex-col").children(
    h.header
      .class("flex items-center gap-1 px-4 pt-3 pb-3")
      .children(OpenListButton(h, "plain"), BotTitle(h, model, b, 36)),
    BotThreadList(h, model, conversationId),
    // New thread at the bottom, under the list, like New Chat under the chats.
    NewThreadButton(h, model),
  )
}

// ---- page ------------------------------------------------------------------------

/**
 * A Bot chat's top bar (one-chat mode, or a plain Bot chat): the room's capsules. The title capsule has the Bot, its
 * state and where it runs; the actions capsule New conversation (or New thread), Stop and Bot settings.
 */
export const BotChatHeader = <B extends View.Children<Message>>(
  h: H,
  model: Model,
  conversationId: string,
  back: B,
  /** Phone, writing a new thread: the threads drawer's button too. */
  drawer = false,
) => {
  const b = botOfChat(model, conversationId)
  if (!b) return TopBar(h, back, [], null)
  // Replies sit in the main flow in one-chat mode; in threads otherwise.
  const list = [
    ...(model.store.messages[conversationId] ?? []),
    ...Object.values(model.store.threads)
      .flat()
      .filter((m) => m.conversationId === conversationId),
  ]
  const turn = runningTurn(list, b.bot.id)
  const mine = sameId(b.bot.ownerId, model.store.me?.person.id)
  const actions = [
    b.bot.chatMode === "single"
      ? mine
        ? IconButton(h, { label: t("botChat.newConversation"), icon: "edit", size: 18 })
            .class("h-10 w-10")
            .disabled(turn !== null)
            .on("click", Message.ClickedNewConversation({ conversationId }))
        : null
      : IconButton(h, { label: t("header.newThread"), icon: "plus", size: 18 })
          .class("h-10 w-10")
          .on("click", Message.ClickedNewThread()),
    turn && mine
      ? Button(h, "danger")
          .class("h-9 px-3")
          .attr("aria-label", t("header.stopNamed", { name: b.bot.displayName }))
          .disabled(model.ui.busy.includes(Busy.stop(turn.botTurnId)))
          .on("click", Message.ClickedStop({ botId: b.bot.id, turnId: turn.botTurnId }))
          .children(h.span.class("h-2.5 w-2.5 rounded-sm bg-[var(--danger)]"), t("header.stop"))
      : null,
  ].filter((x) => x !== null)
  return TopBar(
    h,
    back,
    [BotTitle(h, model, b, 40)],
    actions.length === 0 ? null : actions,
    drawer ? [DrawerButton(h, model)] : null,
  )
}

/**
 * The open thread's header, in capsules like every top bar: Back (phone), `Atlas › Fix the deploy` with the Bot's state,
 * then the thread menu and Stop (desktop) or the threads drawer's round button (phone, in place of "…").
 */
const ThreadHeader = (h: H, model: Model, b: BotWithStatus, rootId: string) => {
  const status = botStateFor(model.store, b.bot.id) ?? b.status
  const turn = runningTurn(model.store.threads[rootId] ?? [], b.bot.id)
  const mine = sameId(b.bot.ownerId, model.store.me?.person.id)
  const stop =
    turn && mine
      ? Button(h, "danger")
          // Phone: a round button, only its square, so the thread's name keeps the room.
          .class("h-9 px-3 max-md:w-10 max-md:px-0")
          .attr("aria-label", t("header.stopNamed", { name: b.bot.displayName }))
          .disabled(model.ui.busy.includes(Busy.stop(turn.botTurnId)))
          .on("click", Message.ClickedStop({ botId: b.bot.id, turnId: turn.botTurnId }))
          .children(
            h.span.class("h-2.5 w-2.5 rounded-sm bg-[var(--danger)]"),
            h.span.class("max-md:sr-only").children(t("header.stop")),
          )
      : null
  return TopBar(
    h,
    // Phone: back leaves the chat, as in any chat; the threads are in the drawer.
    [BackPill(h, AppRoute.Home.href())],
    [
      BotAvatar(h, model, b.bot, { size: 40, dot: status.state }),
      h.div.class("min-w-0 flex-1").children(
        h.h2
          .attrs({ "data-crumbs": "" })
          .class("flex min-w-0 items-center gap-1 text-[15px] font-semibold")
          .children(
            h.button
              .attrs({
                type: "button",
                title: t("botChat.allThreads"),
                "aria-label": t("botChat.backTo", { name: b.bot.displayName }),
              })
              // Phone: the photo says whose thread it is; the name is the thread's alone.
              .class("flex max-w-[45%] shrink-0 items-center px-1 -mx-1 hover:bg-[var(--hover)] max-md:hidden")
              .on("click", Message.ClickedCloseThread())
              .children(h.span.attr("dir", "auto").class("truncate").children(b.bot.displayName)),
            h.span.class("contents max-md:hidden").children(ThreadCrumb(h, model)),
            h.span.attr("dir", "auto").class("min-w-0 truncate md:hidden").children(openThreadName(model)),
          ),
        h.p
          .attrs({ role: "status", "aria-live": "polite" })
          .class("truncate text-xs text-[var(--muted)]")
          .children(botStateWords(status.state, status.detail)),
      ),
    ],
    // Phone: only Stop stays in this capsule; Rename / Leave / Delete are a long-press in the drawer.
    [h.div.class("flex max-md:hidden").children(ThreadMenuButton(h, model)), stop],
    [DrawerButton(h, model)],
    stop === null,
  )
}

/**
 * No thread open: who the Bot is (on a phone, its threads instead once it has any), and the composer. On a phone the
 * composer waits for New thread once there are threads: typing happens in a thread, the list is for picking one.
 */
const StartScreen = (h: H, model: Model, conversationId: string, b: BotWithStatus) => {
  const status = botStateFor(model.store, b.bot.id) ?? b.status
  const hasThreads = botThreadRows(model, conversationId).length > 0
  const composing = !hasThreads || model.ui.startingThread === conversationId
  return h.div.class("flex min-h-0 flex-1 flex-col").children(
    // Phone: the same top bar as any chat, since the threads pane is hidden there.
    h.div
      .class("md:hidden")
      .children(BotChatHeader(h, model, conversationId, [BackPill(h, AppRoute.Home.href())], hasThreads && composing)),
    // Phone, no thread open and not starting one: the threads (the pane beside is hidden there).
    composing
      ? null
      : h.section
          .attr("aria-label", t("botChat.threadsOf", { name: b.bot.displayName }))
          // On a glass card like the sidebar's, not bare on the wallpaper.
          .class("glass mx-3 mt-1 mb-2 flex min-h-0 flex-1 flex-col rounded-2xl pt-3 md:hidden")
          .children(BotThreadList(h, model, conversationId)),
    // Who the Bot is, over a new thread's composer; on a phone not over the list.
    h.div.class("flex min-h-0 flex-1 flex-col overflow-y-auto", !composing && "max-md:hidden").children(
      h.div.class("mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-5 px-4 py-8").children(
        // Who the Bot is, on a small glass card over the wallpaper (Telegram's empty chat).
        h.div
          .class("glass mx-auto flex max-w-sm flex-col items-center gap-2 rounded-3xl px-6 py-5 text-center")
          .children(
            BotAvatar(h, model, b.bot, { size: 64, ring: status.state, dot: status.state }),
            h.h2
              .attr("dir", "auto")
              .class("text-xl font-semibold tracking-tight")
              .children(t("botChat.start", { name: b.bot.displayName })),
            h.p
              .class("max-w-md text-sm text-[var(--muted)]")
              .children(t("botChat.startSub", { name: b.bot.displayName })),
            h.p.class("text-xs text-[var(--muted)]").children(runsOn(model, b)),
          ),
        h.ol.class("empty:hidden").children(pendingIn(model, conversationId, null).map((p) => PendingRow(h, model, p))),
      ),
    ),
    // The composer sits at the bottom, where it is in every chat; on a phone only for a new thread.
    h.div.class("flex flex-col", !composing && "max-md:hidden").children(
      Composer(h, model, {
        draftKey: conversationId,
        placeholder: t("placeholder.bot", { name: b.bot.displayName }),
        alsoSendLabel: null,
      }),
    ),
  )
}

/** The page of a threads-mode Bot chat: the open thread full width, or the start screen. */
export const BotThreadsPage = (h: H, model: Model, conversationId: string) => {
  const b = botOfChat(model, conversationId)
  if (!b) return null
  const rootId = model.ui.threadRootId
  return h.section
    .attrs({ "aria-label": t("conversation"), "data-bot-chat": "threads" })
    .class("flex min-h-0 min-w-0 flex-1 flex-col")
    .children(
      NeedsYouStrip(h, model, b),
      BotChatRunner(h, model, b.bot),
      rootId
        ? ThreadPanel(h, model, rootId, {
            header: ThreadHeader(h, model, b, rootId),
            // A Bot's thread is the conversation: no "Reply in thread".
            placeholder: t("placeholder.botThread", { name: b.bot.displayName }),
          })
        : StartScreen(h, model, conversationId, b),
      ThreadsDrawer(h, model, conversationId, b),
    )
}

// ---- Bot settings ----------------------------------------------------------------

/** A tiny drawing of each mode: a list of threads, or one run of bubbles. */
const Illustration = (h: H, mode: ChatMode) =>
  h.span
    .attr("aria-hidden", "true")
    .class("flex h-14 w-full flex-col justify-center gap-1 rounded-md bg-[var(--surface-2)] px-2.5")
    .children(
      mode === "threads"
        ? [0, 1, 2].map((i) =>
            h.span
              .key(String(i))
              .class("flex items-center gap-1.5")
              .children(
                h.span.class(
                  "h-2 w-2 shrink-0 rounded-full",
                  i === 0 ? "bg-[var(--accent)]" : "bg-[var(--rule-strong)]",
                ),
                h.span.class("h-1.5 rounded-full bg-[var(--rule-strong)]").style({ width: `${[70, 52, 62][i]}%` }),
              ),
          )
        : [
            h.span.key("a").class("ms-auto h-2.5 w-[45%] rounded-full bg-[var(--accent)] opacity-70"),
            h.span.key("b").class("h-2.5 w-[60%] rounded-full bg-[var(--rule-strong)]"),
            h.span.key("c").class("ms-auto h-2.5 w-[35%] rounded-full bg-[var(--accent)] opacity-70"),
          ],
    )

/** Bot settings: Threads or One chat, as two cards with a drawing and a line each. */
export const ChatModeField = (h: H, value: ChatMode, change: (mode: ChatMode) => Message) => {
  const card = (mode: ChatMode, label: string, hint: string) =>
    h.button
      .key(mode)
      .attrs({ type: "button", role: "radio", "aria-checked": value === mode ? "true" : "false", "data-mode": mode })
      .class(
        "flex flex-col gap-2 rounded-lg border p-2.5 text-start transition",
        value === mode
          ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
          : "border-[var(--rule)] hover:bg-[var(--hover)]",
      )
      .on("click", change(mode))
      .children(
        Illustration(h, mode),
        h.span
          .class("flex items-center gap-2")
          .children(
            h.span
              .class(
                "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                value === mode ? "border-[var(--accent)]" : "border-[var(--rule-strong)]",
              )
              .children(value === mode ? h.span.class("h-2 w-2 rounded-full bg-[var(--accent)]") : null),
            h.span.class("text-sm font-semibold").children(label),
          ),
        h.span.class("text-xs font-normal text-[var(--muted)]").children(hint),
      )
  return h.div.class("flex flex-col gap-1.5 text-sm font-medium").children(
    h.span.attr("id", "chat-mode-label").children(t("botChat.mode")),
    h.div
      .attrs({ role: "radiogroup", "aria-labelledby": "chat-mode-label" })
      .class("grid grid-cols-2 gap-2")
      .children(
        card("threads", t("botChat.threads"), t("botChat.threadsHint")),
        card("single", t("botChat.single"), t("botChat.singleHint")),
      ),
    h.p.class("text-xs font-normal text-[var(--muted)]").children(t("botChat.switchNote")),
  )
}
