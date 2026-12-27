// A Bot chat's header: Back, the Bot and what it does now (a tap opens its settings, or its profile), Stop while it
// works (also in another Thread: it says which), and a line under it: the open Thread (a tap lists them all) and New Thread, or New conversation in one chat.
import { botStateFor, botStateWords, sameId, type Store, turnToStop } from "@nawah/client"
import type { BotWithStatus } from "@nawah/contracts"
import { type ReactNode, useEffect, useState } from "react"
import { back, closeSide, openSide, useAddress } from "../../../app/nav.ts"
import { useShell } from "../../../app/shellContext.ts"
import { threadName } from "../../../app/select.ts"
import { openSheet, setUi, useUi } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { BotTag, Button, Capsule, cn, Icon, IconButton, useToast } from "../../../ui/index.ts"
import { pressRow, ringInside } from "../../../ui/press.ts"
import { NextRow } from "../../agents/NextRow.tsx"
import { focusComposer } from "../../conversation/composer/send.ts"
import { ChatMenu } from "../../conversation/Header.tsx"
import { PinLine } from "../../conversation/pins/Pins.tsx"
import { SearchBar } from "../../conversation/Search.tsx"
import { BotAvatar } from "../../shell/avatars.tsx"
import { findRoot, loadThread } from "../../thread/load.ts"
import { ThreadMenuButton } from "../../thread/threads.tsx"

/** Shows a Bot's Thread as the page; with one pane the list of Threads was over it. */
export const useOpenBotThread = () => {
  const { single } = useShell()
  const { side } = useAddress()
  return (rootId: string | null) => {
    setUi({ threadRootId: rootId, threadRename: null })
    if (single && side !== null) closeSide()
  }
}

/** The start screen with its composer. */
export const useNewThread = (conversationId: string) => {
  const open = useOpenBotThread()
  return () => {
    open(null)
    focusComposer(conversationId)
  }
}

const Stop = ({ botId, turnId, label }: { botId: string; turnId: string; label: string }) => {
  const session = useSession()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  return (
    <Button
      aria-label={label}
      className="shrink-0 gap-1.5 px-3.5 text-danger"
      busy={busy === turnId}
      onClick={() => {
        setBusy(turnId)
        session
          .call("bots.stop", { botId: botId as never, turnId: turnId as never })
          .catch((e: Error) => toast(e.message))
          .finally(() => setBusy(null))
      }}
    >
      <Icon name="stop" size={18} />
      {t("header.stop")}
    </Button>
  )
}

const line = "flex min-h-hit min-w-0 items-center gap-2 px-3 text-sub"

const NewButton = ({ label, disabled, onClick }: { label: string; disabled?: boolean; onClick: () => void }) => (
  <button
    type="button"
    disabled={disabled === true}
    className={cn(
      line,
      "shrink-0 rounded-control font-semibold text-accent-text disabled:opacity-50",
      pressRow,
      ringInside,
    )}
    onClick={onClick}
  >
    <Icon name="plus" size={18} />
    {label}
  </button>
)

/** Threads not loaded yet that a busy Bot may work in: those said to be at work, and the newest. Their ids, by comma. */
const unread = (store: Store, conversationId: string) => {
  const roots = [...(store.threadLists[conversationId] ?? []), ...(store.messages[conversationId] ?? [])]
  const busy = roots.filter((m) => store.botThreads[m.id] !== undefined)
  const newest = (store.threadLists[conversationId] ?? []).slice(0, 3)
  return [...new Set([...busy, ...newest].map((m) => m.id as string))].filter((id) => !store.threads[id]).join()
}

/** The turn Stop ends. Only a loaded Thread shows its turn, so while the Bot works and none is found it looks further. */
const useTurn = (b: BotWithStatus, conversationId: string, open: string | null, mine: boolean) => {
  const session = useSession()
  const { store } = useSessionState()
  const turn = mine ? turnToStop(store, conversationId, b.bot.id, open) : null
  const { state } = botStateFor(store, b.bot.id) ?? b.status
  const look = mine && turn === null && (state === "working" || state === "needs-you")
  const ids = look ? unread(store, conversationId) : ""
  useEffect(() => {
    for (const id of ids === "" ? [] : ids.split(",")) void loadThread(session, id).catch(() => {})
  }, [session, ids])
  return turn
}

export const BotHeader = ({
  bot: b,
  conversationId,
  rootId,
}: {
  bot: BotWithStatus
  conversationId: string
  /** The open Thread; null on the start screen, and in one chat. */
  rootId: string | null
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const { single, narrow, listShown, toggleList } = useShell()
  const { side } = useAddress()
  const toast = useToast()
  const view = store.conversations[conversationId]
  const searching = useUi((u) => u.search?.conversationId === conversationId)
  const startNew = useNewThread(conversationId)
  const status = botStateFor(store, b.bot.id) ?? b.status
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  const oneChat = b.bot.chatMode === "single"
  const turn = useTurn(b, conversationId, rootId ?? (oneChat ? "main" : null), mine)
  const root = rootId === null ? undefined : findRoot(store, rootId)
  const listed = side?._tag === "threads"
  // In another Thread: its name goes under the Bot's, beside Stop.
  const other = turn?.threadId ? findRoot(store, turn.threadId) : undefined
  const thread = turn?.threadId ? iso((other && threadName(other)) || t("title.thread")) : null
  const openBot = () => openSheet(mine ? { _tag: "BotSettings", botId: b.bot.id } : { _tag: "Profile", id: b.bot.id })
  const settingsLabel = t(mine ? "title.botSettings" : "profile.title")
  const newConversation = () =>
    session.call("bots.newConversation", { conversationId: conversationId as never }).then(
      () => focusComposer(conversationId),
      (e: Error) => toast(e.message),
    )
  const below: ReactNode = oneChat ? (
    <div className="flex items-center justify-between">
      <span className={cn(line, "text-muted")}>{t("chat.one")}</span>
      {mine ? (
        <NewButton label={t("botChat.newConversation")} disabled={turn !== null} onClick={newConversation} />
      ) : null}
    </div>
  ) : (
    <div className="flex items-center">
      <button
        type="button"
        aria-expanded={listed}
        className={cn(line, "flex-1 rounded-control text-start", pressRow, ringInside)}
        onClick={() => (listed ? closeSide() : openSide({ _tag: "threads" }))}
      >
        <Icon name="thread" size={18} />
        <span className="sr-only">{t("chat.allThreads")}: </span>
        <b dir="auto" className="min-w-0 truncate font-semibold">
          {rootId === null ? t("chat.new") : (root && threadName(root)) || t("title.thread")}
        </b>
        <Icon name="chevronDown" size={18} className="text-muted" />
      </button>
      {root ? <ThreadMenuButton root={root} /> : null}
      {rootId === null ? null : <NewButton label={t("chat.new")} onClick={startNew} />}
    </div>
  )
  if (searching) return <SearchBar conversationId={conversationId} label={t("search.chat")} />
  return (
    <div className="relative z-10 px-2 pt-2 md:px-3" data-topbar="" data-narrow={narrow ? "" : undefined}>
      <Capsule
        start={
          <IconButton
            label={single ? t("common.back") : t(listShown ? "hideList" : "showList")}
            icon={single ? "back" : "sidebar"}
            {...(single ? {} : { "aria-expanded": listShown })}
            onClick={single ? back : toggleList}
          />
        }
        photo={<BotAvatar bot={b.bot} size={40} live dot={status.state} />}
        title={b.bot.displayName}
        tag={<BotTag />}
        sub={
          <span role="status" aria-live="polite">
            {thread === null
              ? botStateWords(status.state, status.detail)
              : t(status.state === "needs-you" ? "chat.waitsIn" : "chat.worksIn", { thread })}
          </span>
        }
        onOpen={openBot}
        openLabel={settingsLabel}
        end={
          <>
            {turn ? (
              <Stop
                botId={b.bot.id}
                turnId={turn.turnId}
                label={
                  thread === null
                    ? t("header.stopNamed", { name: b.bot.displayName })
                    : t("chat.stopIn", { name: iso(b.bot.displayName), thread })
                }
              />
            ) : null}
            {view ? (
              <ChatMenu
                view={view}
                settings={{ value: "settings", label: settingsLabel, icon: mine ? "gear" : "bot", run: openBot }}
              />
            ) : null}
          </>
        }
        below={
          <>
            {below}
            {rootId === null ? <NextRow bot={b.bot} /> : null}
            {/* Of the open Thread, or of the one chat: the start screen has no messages. */}
            {rootId !== null || oneChat ? <PinLine conversationId={conversationId} threadRootId={rootId} /> : null}
          </>
        }
      />
    </div>
  )
}
