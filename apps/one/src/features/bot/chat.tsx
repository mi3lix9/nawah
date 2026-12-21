// Port of apps/web/src/features/bot/chat.ts (+ NeedsYouStrip and runsOn from view.ts): a Bot chat in "threads" mode,
// laid out like a Group with rooms: a threads pane beside the page, the open thread full width, a start screen with the
// composer when none is open; on a phone the threads are a drawer from the end edge. Also the one-chat Bot header.
import { botStateFor, myRunnerOf } from "@nawah/client"
import { BotChatRunner } from "./access.tsx"
import {
  botStateWords,
  lastActiveRoot,
  pendingApprovalsFor,
  rowTime,
  runningTurn,
  sameId,
  type Store,
} from "@nawah/client"
import type { BotWithStatus } from "@nawah/contracts"
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react"
import { ownTopBar } from "../../app/chrome.ts"
import { useMobile } from "../../app/mobile.ts"
import { threadName } from "../../app/select.ts"
import { getUi, openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { BotBadge, Button, cn, Icon, IconButton, SearchField, useToast } from "../../ui/index.ts"
import { Composer } from "../conversation/Composer.tsx"
import { focusComposer } from "../conversation/composer/send.ts"
import { useTailRows } from "../conversation/MessageList.tsx"
import { scrollToId } from "../conversation/reveal.ts"
import { BackPill, ChatTitle, ThreadCrumb, TopBar } from "../conversation/topbar.tsx"
import { useOpenThreadName } from "../conversation/Header.tsx"
import { BotAvatar } from "../shell/avatars.tsx"
import { findRoot, loadThreads } from "../thread/actions.ts"
import { ThreadPanel } from "../thread/ThreadPanel.tsx"
import { ThreadContextMenu, ThreadMenuButton } from "../thread/threads.tsx"
import { PinCapsule } from "../conversation/pins/Pins.tsx"
import { NextCapsule } from "../agents/NextCapsule.tsx"
import { botOfChat, botThreadRows, type ThreadState } from "./mode.ts"
import { GlassFill } from "../../ui/GlassFill"

/** Where a Bot runs, in words: "Runs on: ali-laptop · nawah". */
export const runsOn = (store: Store, b: BotWithStatus) => {
  // Someone running the Bot on their own computer: theirs, with its project or the Bot's own folder.
  const mine = myRunnerOf(store, b.bot.id)
  if (mine)
    return t("runsOn", {
      machine: store.connectors.find((c) => c.id === mine.connectorId)?.name ?? t("runner.computer"),
      project: mine.t3ProjectName ?? t("runner.ownFolder"),
    })
  const machine = store.connectors.find((c) => c.id === b.bot.connectorId)?.name ?? t("common.ownersComputer")
  return t("runsOn", { machine, project: b.bot.t3ProjectName })
}

/** My own computer's state while I run the Bot there, else its owner's. */
const statusOf = (store: Store, b: BotWithStatus) => botStateFor(store, b.bot.id) ?? b.status

/** Opens a Bot thread as the page (both platforms: the Bot chat shows it full width). */
const openBotThread = (rootId: string) =>
  setUi({ threadRootId: rootId, threadRename: null, botDrawer: false, threadsPanel: null, pinsPanel: null })

/** New thread: the start screen with its composer (on a phone, the composer for a new thread). */
const newThread = (conversationId: string, mobile: boolean) => {
  setUi((u) => ({ threadRootId: null, botDrawer: false, startingThread: mobile ? conversationId : u.startingThread }))
  focusComposer(conversationId)
}

/** Stop the Bot's running turn: a red button with its square. */
const useStop = () => {
  const session = useSession()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  return {
    busy,
    stop: (botId: string, turnId: string) => {
      setBusy(turnId)
      session
        .call("bots.stop", { botId: botId as never, turnId: turnId as never })
        .catch((e: Error) => toast(e.message))
        .finally(() => setBusy(null))
    },
  }
}

/** "Atlas needs your OK": stays until every pending approval is decided. Owner only. */
export const NeedsYouStrip = ({ bot: b }: { bot: BotWithStatus }) => {
  const { store } = useSessionState()
  // The owner, or someone running it on their own computer: their turns' approvals are theirs.
  if (!sameId(b.bot.ownerId, store.me?.person.id) && !myRunnerOf(store, b.bot.id)) return null
  const pending = pendingApprovalsFor(store, b.bot.id)
  const first = pending[0]
  if (!first) return null
  return (
    <div
      role="region"
      aria-label={t("body.needsYou", { name: b.bot.displayName })}
      className="flex items-center gap-3 border-b border-[var(--rule)] bg-[var(--warn-soft)] px-4 py-2.5"
    >
      <span className="text-[var(--warn)]">
        <Icon name="hand" size={22} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">
          {pending.length > 1
            ? t("body.needsOkCount", { name: b.bot.displayName, count: pending.length })
            : t("body.needsOk", { name: b.bot.displayName })}
        </p>
        <p dir="auto" className="truncate text-xs text-[var(--ink-2)]">
          {first.summary}
        </p>
      </div>
      <Button variant="warn" className="h-8" onClick={() => scrollToId(`approval-${first.id}`)}>
        {t("body.review")}
      </Button>
    </div>
  )
}

// ---- threads list ------------------------------------------------------------------

const StateMark = ({ state, unread }: { state: ThreadState; unread: boolean }) => {
  const slot = "flex h-5 w-5 shrink-0 items-center justify-center"
  switch (state) {
    case "working":
      return (
        <span data-state="working" className={slot}>
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent motion-reduce:animate-none" />
        </span>
      )
    case "needs-you":
      return (
        <span data-state="needs-you" className={cn(slot, "text-[var(--warn)]")}>
          <Icon name="hand" size={15} />
        </span>
      )
    case "waiting":
      return (
        <span data-state="waiting" className={cn(slot, "text-[var(--muted)]")}>
          <Icon name="clock" size={14} />
        </span>
      )
    default:
      return (
        <span className={slot}>
          {unread ? <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--accent)]" /> : null}
        </span>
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
export const BotThreadList = ({ conversationId, menus = false }: { conversationId: string; menus?: boolean }) => {
  const { store } = useSessionState()
  const query = useUi((u) => u.botThreadsQuery)
  const current = useUi((u) => u.threadRootId)
  const rows = botThreadRows(store, conversationId, query)
  const loaded = store.threadLists[conversationId] !== undefined || rows.length > 0
  const now = Date.now()
  const empty = query.trim() !== "" ? t("threads.noMatch", { query: query.trim() }) : null
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2 px-3 pb-2">
        <SearchField label={t("threads.search")} value={query} onChange={(v) => setUi({ botThreadsQuery: v })} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {!loaded ? (
          <p role="status" className="p-4 text-sm text-[var(--muted)]">
            {t("common.loading")}
          </p>
        ) : rows.length === 0 ? (
          // No threads at all says nothing: the start screen and the composer already invite the first one.
          empty === null ? null : (
            <p className="px-4 py-8 text-center text-sm text-[var(--muted)]">{empty}</p>
          )
        ) : (
          <ul aria-label={t("threads.title")}>
            {rows.map(({ root, state }) => {
              const on = current === root.id
              const unread = store.threadUnread[root.id] === true
              const words = stateWords(state)
              const name = threadName(root) || t("title.thread")
              const button = (
                <button
                  type="button"
                  aria-current={on ? "true" : undefined}
                  aria-label={[name, words, unread ? t("common.unread") : null].filter(Boolean).join(", ")}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start transition hover:bg-[var(--hover)]",
                    on && "bg-[var(--selected)] hover:bg-[var(--selected)]",
                  )}
                  onClick={() => openBotThread(root.id)}
                >
                  <StateMark state={state} unread={unread} />
                  <span className="min-w-0 flex-1">
                    <span
                      dir="auto"
                      className={cn(
                        "block truncate text-[14px]",
                        unread || on ? "font-semibold text-[var(--ink)]" : "text-[var(--ink-2)]",
                      )}
                    >
                      {name}
                    </span>
                    <span
                      className={cn(
                        "block truncate text-xs",
                        state === "needs-you" ? "text-[var(--warn)]" : "text-[var(--muted)]",
                      )}
                    >
                      {[words, rowTime(root.lastReplyAt ?? root.createdAt, now)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </button>
              )
              // A message the Bot hasn't answered yet isn't a thread: nothing to rename or delete.
              return (
                <li key={root.id}>
                  {menus && root.lastReplyAt !== null ? (
                    <ThreadContextMenu root={root} bot onOpen={() => openBotThread(root.id)} className="outline-none">
                      {button}
                    </ThreadContextMenu>
                  ) : (
                    button
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

/** The Bot in a header, as any chat's title: its photo and state; a tap opens its settings (mine) or its profile. */
const BotTitle = ({ bot: b, size }: { bot: BotWithStatus; size: number }) => {
  const { store } = useSessionState()
  const status = statusOf(store, b)
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  return (
    <ChatTitle
      // Like a person's photo in a header: the state is the dot, no ring.
      avatar={<BotAvatar bot={b.bot} size={size} dot={status.state} />}
      name={b.bot.displayName}
      after={<BotBadge />}
      sub={botStateWords(status.state, status.detail)}
      live
      label={mine ? t("title.botSettings") : t("profile.title")}
      onClick={() => openSheet(mine ? { _tag: "BotSettings", botId: b.bot.id } : { _tag: "Profile", id: b.bot.id })}
    />
  )
}

/** The threads pane beside the page (desktop), like a Group's rooms sidebar. For the shell's second column. */
export const BotThreadsSidebar = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const mobile = useMobile()
  const current = useUi((u) => u.threadRootId)
  const b = botOfChat(store, conversationId)
  if (!b) return null
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-2 px-4 pt-3 pb-3">
        <BotTitle bot={b} size={36} />
      </header>
      <BotThreadList conversationId={conversationId} />
      {/* New thread at the bottom, under the list, like New Chat under the chats. */}
      <button
        type="button"
        aria-current={current === null ? "page" : undefined}
        className={cn(
          "mx-3 mt-1 mb-3 flex items-center gap-2 rounded-lg border border-[var(--rule)] bg-[var(--bg)] px-3 py-2 text-sm font-medium shadow-xs transition hover:bg-[var(--hover)]",
          current === null && "border-[var(--accent)] text-[var(--accent)]",
        )}
        onClick={() => newThread(conversationId, mobile)}
      >
        <Icon name="plus" size={16} />
        {t("header.newThread")}
      </button>
    </div>
  )
}

/** Phone: the header's threads button (in place of a thread's "…"), Telegram's topics; opens the threads drawer. */
const DrawerButton = () => {
  const open = useUi((u) => u.botDrawer)
  return (
    // A round capsule of its own, like Back.
    <button
      type="button"
      aria-label={t("threads.title")}
      aria-haspopup="dialog"
      aria-expanded={open}
      data-glass=""
      className="glass-pill relative flex w-12 shrink-0 items-center justify-center text-[var(--ink)] md:hidden"
      onClick={() => setUi((u) => ({ botDrawer: !u.botDrawer }))}
    >
      <GlassFill />
      <Icon name="sidebar" size={20} />
    </button>
  )
}

/** Phone: the threads, sliding in from the end edge over the thread (Telegram's topics); New thread on top. */
export const ThreadsDrawer = ({ conversationId, bot: b }: { conversationId: string; bot: BotWithStatus }) => {
  const open = useUi((u) => u.botDrawer)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 md:hidden">
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="absolute inset-0 cursor-default bg-black/40"
        onClick={() => setUi({ botDrawer: false })}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("botChat.threadsOf", { name: b.bot.displayName })}
        className="drawer-end absolute inset-y-0 end-0 flex w-[85%] max-w-sm flex-col bg-[var(--bg)] shadow-[var(--shadow)]"
        // Clear of the status and navigation bars on a phone with edge-to-edge drawing (8px on the web).
        style={{ paddingTop: "calc(8px + env(safe-area-inset-top))", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <header className="flex items-center gap-2 px-3 pt-1 pb-3">
          <div className="min-w-0 flex-1">
            <BotTitle bot={b} size={40} />
          </div>
          <IconButton
            label={t("header.newThread")}
            icon="plus"
            size={18}
            className="h-10 w-10"
            onClick={() => newThread(conversationId, true)}
          />
        </header>
        <BotThreadList conversationId={conversationId} menus />
      </div>
    </div>
  )
}

// ---- page ------------------------------------------------------------------------

const StopTurn = ({ bot: b, turnId, compact }: { bot: BotWithStatus; turnId: string; compact?: boolean }) => {
  const { busy, stop } = useStop()
  return (
    <Button
      variant="danger"
      // Phone: a round button, only its square, so the thread's name keeps the room.
      className={cn("h-9 px-3", compact && "max-md:w-10 max-md:px-0")}
      aria-label={t("header.stopNamed", { name: b.bot.displayName })}
      disabled={busy === turnId}
      onClick={() => stop(b.bot.id, turnId)}
    >
      <span className="h-2.5 w-2.5 rounded-sm bg-[var(--danger)]" />
      <span className={compact ? "max-md:sr-only" : undefined}>{t("header.stop")}</span>
    </Button>
  )
}

/**
 * A Bot chat's top bar (one-chat mode, or a threads-mode start screen on a phone): the title capsule has the Bot and
 * its state; the actions capsule New conversation (or New thread) and Stop.
 */
export const BotChatHeader = ({
  conversationId,
  back,
  drawer = false,
}: {
  conversationId: string
  back: ReactNode
  /** Phone, writing a new thread: the threads drawer's button too. */
  drawer?: boolean
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const mobile = useMobile()
  const toast = useToast()
  const b = botOfChat(store, conversationId)
  if (!b) return <TopBar back={back} title={null} actions={null} />
  // Replies sit in the main flow in one-chat mode; in threads otherwise.
  const list = [
    ...(store.messages[conversationId] ?? []),
    ...Object.values(store.threads)
      .flat()
      .filter((m) => m.conversationId === conversationId),
  ]
  const turn = runningTurn(list, b.bot.id)
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  const first =
    b.bot.chatMode === "single" ? (
      mine ? (
        <IconButton
          label={t("botChat.newConversation")}
          icon="edit"
          size={18}
          className="h-10 w-10"
          disabled={turn !== null}
          onClick={() =>
            session.call("bots.newConversation", { conversationId: conversationId as never }).then(
              () => focusComposer(conversationId),
              (e: Error) => toast(e.message),
            )
          }
        />
      ) : null
    ) : (
      <IconButton
        label={t("header.newThread")}
        icon="plus"
        size={18}
        className="h-10 w-10"
        onClick={() => newThread(conversationId, mobile)}
      />
    )
  const stop = turn && mine ? <StopTurn bot={b} turnId={turn.botTurnId} /> : null
  return (
    <TopBar
      back={back}
      title={<BotTitle bot={b} size={40} />}
      // A single-chat Bot's main flow has pins; a threads-mode chat's pins belong to each thread.
      pin={b.bot.chatMode === "single" ? <PinCapsule conversationId={conversationId} threadRootId={null} /> : undefined}
      actions={
        first || stop ? (
          <>
            {first}
            {stop}
          </>
        ) : null
      }
      end={drawer ? <DrawerButton /> : undefined}
    />
  )
}

/**
 * The open thread's header, in capsules like every top bar: Back (phone), `Atlas › Fix the deploy` with the Bot's state,
 * then the thread menu and Stop (desktop) or the threads drawer's round button (phone, in place of "…").
 */
const ThreadHeader = ({ bot: b, rootId }: { bot: BotWithStatus; rootId: string }) => {
  const { store } = useSessionState()
  const crumb = useOpenThreadName()
  const status = statusOf(store, b)
  const turn = runningTurn(store.threads[rootId] ?? [], b.bot.id)
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  const root = findRoot(store, rootId)
  const stop = turn && mine ? <StopTurn bot={b} turnId={turn.botTurnId} compact /> : null
  return (
    <TopBar
      // Phone: back leaves the chat, as in any chat; the threads are in the drawer.
      back={<BackPill />}
      title={
        <>
          <BotAvatar bot={b.bot} size={40} dot={status.state} />
          <div className="min-w-0 flex-1">
            <h2 data-crumbs="" className="flex min-w-0 items-center gap-1 text-[17px] font-semibold">
              <button
                type="button"
                aria-label={t("botChat.backTo", { name: b.bot.displayName })}
                // Phone: the photo says whose thread it is; the name is the thread's alone.
                className="-mx-1 flex max-w-[45%] shrink-0 items-center px-1 hover:bg-[var(--hover)] max-md:hidden"
                onClick={() => setUi({ threadRootId: null, threadRename: null })}
              >
                <span dir="auto" className="truncate">
                  {b.bot.displayName}
                </span>
              </button>
              <span className="contents max-md:hidden">
                <ThreadCrumb name={crumb} />
              </span>
              <span dir="auto" className="min-w-0 truncate md:hidden">
                {crumb}
              </span>
            </h2>
            <p role="status" aria-live="polite" className="truncate text-[12.5px] leading-4 text-[var(--muted)]">
              {botStateWords(status.state, status.detail)}
            </p>
          </div>
        </>
      }
      // Phone: only Stop stays in this capsule; Rename / Leave / Delete are a long-press in the drawer.
      actions={
        <>
          <div className="flex max-md:hidden">{root ? <ThreadMenuButton root={root} /> : null}</div>
          {stop}
        </>
      }
      end={<DrawerButton />}
      // The thread's own pins.
      pin={root ? <PinCapsule conversationId={root.conversationId} threadRootId={rootId} /> : undefined}
      actionsDesktopOnly={stop === null}
    />
  )
}

/**
 * No thread open: who the Bot is (on a phone, its threads instead once it has any), and the composer. On a phone the
 * composer waits for New thread once there are threads: typing happens in a thread, the list is for picking one.
 */
const StartScreen = ({ conversationId, bot: b }: { conversationId: string; bot: BotWithStatus }) => {
  const { store } = useSessionState()
  const starting = useUi((u) => u.startingThread === conversationId)
  const tail = useTailRows(conversationId, null)
  const status = statusOf(store, b)
  const hasThreads = botThreadRows(store, conversationId).length > 0
  const composing = !hasThreads || starting
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Phone: the same top bar as any chat, since the threads pane is hidden there. */}
      {ownTopBar ? (
        <div className="md:hidden">
          <BotChatHeader conversationId={conversationId} back={<BackPill />} drawer={hasThreads && composing} />
        </div>
      ) : null}
      {/* Phone, no thread open and not starting one: the threads (the pane beside is hidden there). */}
      {composing ? null : (
        <section
          aria-label={t("botChat.threadsOf", { name: b.bot.displayName })}
          // On a glass card like the sidebar's, not bare on the wallpaper.
          className="glass mx-3 mt-1 mb-2 flex min-h-0 flex-1 flex-col rounded-2xl pt-3 md:hidden"
        >
          <BotThreadList conversationId={conversationId} />
        </section>
      )}
      {/* Who the Bot is, over a new thread's composer; on a phone not over the list. */}
      <div className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto", !composing && "max-md:hidden")}>
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-5 px-4 py-8">
          {/* Who the Bot is, on a small glass card over the wallpaper (Telegram's empty chat). */}
          <div className="glass mx-auto flex max-w-sm flex-col items-center gap-2 rounded-3xl px-6 py-5 text-center">
            <BotAvatar bot={b.bot} size={64} ring={status.state} dot={status.state} />
            <h2 dir="auto" className="text-xl font-semibold tracking-tight">
              {t("botChat.start", { name: b.bot.displayName })}
            </h2>
            <p className="max-w-md text-sm text-[var(--muted)]">{t("botChat.startSub", { name: b.bot.displayName })}</p>
            <p className="text-xs text-[var(--muted)]">{runsOn(store, b)}</p>
          </div>
          <ol className="empty:hidden">
            {tail.map((r) => (
              <Fragment key={r.key}>{r.node}</Fragment>
            ))}
          </ol>
        </div>
      </div>
      {/* The composer sits at the bottom, where it is in every chat; on a phone only for a new thread. */}
      <div className={cn("flex flex-col", !composing && "max-md:hidden")}>
        <Composer conversationId={conversationId} threadRootId={null} />
      </div>
    </div>
  )
}

/**
 * Opening a threads-mode Bot chat opens its last active thread, once per visit, on a phone too (back shows the list),
 * and loads its threads list.
 */
const useOpenLastThread = (conversationId: string) => {
  const session = useSession()
  const { store } = useSessionState()
  const done = useRef<string | null>(null)
  const messages = store.messages[conversationId]
  useEffect(() => {
    if (!session.getState().store.threadLists[conversationId])
      void loadThreads(session, conversationId, false).catch(() => {})
  }, [session, conversationId])
  useEffect(() => {
    if (!messages || done.current === conversationId) return
    done.current = conversationId
    const root = getUi().threadRootId === null ? lastActiveRoot(messages) : null
    if (root) openBotThread(root.id)
  }, [conversationId, messages])
}

/** The page of a threads-mode Bot chat: the open thread full width, or the start screen. */
export const BotThreadsPage = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const rootId = useUi((u) => u.threadRootId)
  useOpenLastThread(conversationId)
  const b = botOfChat(store, conversationId)
  if (!b) return null
  return (
    <section aria-label={t("conversation")} data-bot-chat="threads" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <NeedsYouStrip bot={b} />
      <BotChatRunner bot={b.bot} />
      {rootId ? null : <NextCapsule bot={b.bot} />}
      {rootId ? (
        <ThreadPanel
          rootId={rootId}
          full={{
            header: ownTopBar ? <ThreadHeader bot={b} rootId={rootId} /> : null,
            below: <NextCapsule bot={b.bot} />,
          }}
        />
      ) : (
        <StartScreen conversationId={conversationId} bot={b} />
      )}
      <ThreadsDrawer conversationId={conversationId} bot={b} />
    </section>
  )
}
