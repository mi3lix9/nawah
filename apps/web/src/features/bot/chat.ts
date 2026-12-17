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
import { BackPill, ChatTitle, ThreadCrumb, TopBar } from "../conversation/topbar.ts"
import { pendingIn } from "../conversation/update.ts"
import { BotAvatar } from "../group/photo.ts"
import { ThreadMenuButton } from "../thread/threads.ts"
import { ThreadPanel } from "../thread/view.ts"
import { botOfChat, botThreadRows, chatModeOf, type ThreadState } from "./mode.ts"
import { NeedsYouStrip, runsOn } from "./view.ts"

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

/** Tabs, search and rows: in the threads pane, and on a phone's start screen. */
export const BotThreadList = (h: H, model: Model, conversationId: string) => {
  const { closed, query } = model.ui.botThreads
  const rows = botThreadRows(model, conversationId, closed, query)
  const loaded = model.store.threadLists[conversationId] !== undefined || rows.length > 0
  const now = Date.now()
  const tab = (value: boolean, label: string) =>
    h.button
      .attrs({ type: "button", role: "tab", "aria-selected": closed === value ? "true" : "false" })
      .class(
        "h-7 flex-1 rounded-md text-xs font-medium transition",
        closed === value ? "bg-[var(--bg)] text-[var(--ink)] shadow-xs" : "text-[var(--muted)] hover:text-[var(--ink)]",
      )
      .on("click", Message.PickedBotThreadsTab({ conversationId, closed: value }))
      .children(label)
  const empty =
    query.trim() !== "" ? t("threads.noMatch", { query: query.trim() }) : closed ? t("threads.noneClosed") : null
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
      h.div
        .attr("role", "tablist")
        .class("flex gap-1 rounded-lg bg-[var(--surface-2)] p-1")
        .children(tab(false, t("threads.active")), tab(true, t("threads.closed"))),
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
                return h.li.key(root.id).children(
                  h.button
                    .attrs({
                      type: "button",
                      "aria-current": current ? "true" : undefined,
                      "aria-label": [name, words, unread ? t("common.unread") : null].filter(Boolean).join(", "),
                    })
                    .class(
                      "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start transition hover:bg-[var(--hover)]",
                      current && "bg-[var(--selected)] hover:bg-[var(--selected)]",
                    )
                    .on("click", Message.ClickedBotThread({ rootId: root.id }))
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
                    ),
                )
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

/** The Bot in a header, as any chat's title: its photo and state; a tap opens its settings (mine) or its profile. */
const BotTitle = (h: H, model: Model, b: BotWithStatus, size: number) => {
  const status = model.store.botStatus[b.bot.id] ?? b.status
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
    h.header.class("flex items-center px-4 pt-3 pb-3").children(BotTitle(h, model, b, 36)),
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
  return TopBar(h, back, [BotTitle(h, model, b, 40)], actions.length === 0 ? null : actions)
}

/** The open thread's header: `Atlas › Fix the deploy`, the Bot's state, the thread menu and Stop. */
const ThreadHeader = (h: H, model: Model, b: BotWithStatus, rootId: string) => {
  const status = model.store.botStatus[b.bot.id] ?? b.status
  const turn = runningTurn(model.store.threads[rootId] ?? [], b.bot.id)
  const mine = sameId(b.bot.ownerId, model.store.me?.person.id)
  // glass-top: a floating glass bar over the wallpaper (styles.css).
  return h.header.class("glass-top flex items-center gap-2 border-b border-[var(--rule)] px-4 py-2.5").children(
    IconButton(h, { label: t("botChat.backTo", { name: b.bot.displayName }), icon: "back" })
      .class("-ms-1 md:hidden")
      .on("click", Message.ClickedCloseThread()),
    BotAvatar(h, model, b.bot, { size: 32, ring: status.state, dot: status.state }),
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
            .class("flex max-w-[45%] shrink-0 items-center rounded-md px-1 -mx-1 hover:bg-[var(--hover)]")
            .on("click", Message.ClickedCloseThread())
            .children(h.span.attr("dir", "auto").class("truncate").children(b.bot.displayName)),
          ThreadCrumb(h, model),
        ),
      h.p
        .attrs({ role: "status", "aria-live": "polite" })
        .class("truncate text-xs text-[var(--muted)]")
        .children(botStateWords(status.state, status.detail)),
    ),
    ThreadMenuButton(h, model),
    turn && mine
      ? Button(h, "danger")
          .class("h-8 px-3")
          .attr("aria-label", t("header.stopNamed", { name: b.bot.displayName }))
          .disabled(model.ui.busy.includes(Busy.stop(turn.botTurnId)))
          .on("click", Message.ClickedStop({ botId: b.bot.id, turnId: turn.botTurnId }))
          .children(h.span.class("h-2.5 w-2.5 rounded-sm bg-[var(--danger)]"), t("header.stop"))
      : null,
  )
}

/** No thread open: who the Bot is (on a phone, its threads instead once it has any), and the composer. */
const StartScreen = (h: H, model: Model, conversationId: string, b: BotWithStatus) => {
  const status = model.store.botStatus[b.bot.id] ?? b.status
  // Any thread, active or closed: then a phone shows the list, not the intro.
  const hasThreads =
    botThreadRows(model, conversationId, false).length > 0 || botThreadRows(model, conversationId, true).length > 0
  return h.div.class("flex min-h-0 flex-1 flex-col").children(
    // Phone: the same top bar as any chat, since the threads pane is hidden there.
    h.div.class("md:hidden").children(BotChatHeader(h, model, conversationId, [BackPill(h, AppRoute.Home.href())])),
    // Phone: the threads first (search and tabs on top), since the pane beside is hidden there.
    h.section
      .attr("aria-label", t("botChat.threadsOf", { name: b.bot.displayName }))
      // On a glass card like the sidebar's, not bare on the wallpaper.
      .class(
        "glass mx-3 mt-1 flex min-h-0 flex-col rounded-2xl pt-3 md:hidden",
        hasThreads ? "mb-2 flex-1" : "shrink-0",
      )
      .children(BotThreadList(h, model, conversationId)),
    // Who the Bot is; on a phone only until the first thread, the list says the rest.
    h.div.class("flex min-h-0 flex-1 flex-col overflow-y-auto", hasThreads && "max-md:hidden").children(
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
    // The composer sits at the bottom, where it is in every chat.
    Composer(h, model, {
      draftKey: conversationId,
      placeholder: t("placeholder.bot", { name: b.bot.displayName }),
      alsoSendLabel: null,
    }),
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
      rootId
        ? ThreadPanel(h, model, rootId, { header: ThreadHeader(h, model, b, rootId) })
        : StartScreen(h, model, conversationId, b),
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
