// A Bot chat's header: Back, the Bot and what it does now (a tap opens its settings, or its profile), Stop while it
// works, and a line under it: the open Thread (a tap lists them all) and New Thread, or New conversation in one chat.
import { botStateFor, botStateWords, runningTurn, sameId, type Store } from "@nawah/client"
import type { BotWithStatus, Message } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { back, closeSide, openSide, useAddress } from "../../../app/nav.ts"
import { useShell } from "../../../app/shellContext.ts"
import { threadName } from "../../../app/select.ts"
import { openSheet, setUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { BotTag, Button, Capsule, cn, Icon, IconButton, useToast } from "../../../ui/index.ts"
import { pressRow, ringInside } from "../../../ui/press.ts"
import { NextRow } from "../../agents/NextRow.tsx"
import { focusComposer } from "../../conversation/composer/send.ts"
import { BotAvatar } from "../../shell/avatars.tsx"
import { findRoot } from "../../thread/actions.ts"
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

const Stop = ({ botId, turnId, name }: { botId: string; turnId: string; name: string }) => {
  const session = useSession()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  return (
    <Button
      aria-label={t("header.stopNamed", { name })}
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

/** The messages the Bot may be writing in: the open Thread's, or in one chat the main flow. */
const flow = (store: Store, conversationId: string, rootId: string | null): ReadonlyArray<Message> =>
  rootId === null ? (store.messages[conversationId] ?? []) : (store.threads[rootId] ?? [])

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
  const startNew = useNewThread(conversationId)
  const status = botStateFor(store, b.bot.id) ?? b.status
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  const turn = runningTurn(flow(store, conversationId, rootId), b.bot.id)
  const root = rootId === null ? undefined : findRoot(store, rootId)
  const listed = side?._tag === "threads"
  const oneChat = b.bot.chatMode === "single"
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
      {rootId === null ? null : <NewButton label={t("chat.new")} onClick={startNew} />}
    </div>
  )
  return (
    <div className="bot-top relative z-10 px-2 pt-2 md:px-3" data-topbar="" data-narrow={narrow ? "" : undefined}>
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
            {botStateWords(status.state, status.detail)}
          </span>
        }
        onOpen={() => openSheet(mine ? { _tag: "BotSettings", botId: b.bot.id } : { _tag: "Profile", id: b.bot.id })}
        openLabel={t(mine ? "title.botSettings" : "profile.title")}
        end={
          <>
            {turn && mine ? <Stop botId={b.bot.id} turnId={turn.botTurnId} name={b.bot.displayName} /> : null}
            {root ? <ThreadMenuButton root={root} /> : null}
          </>
        }
        below={
          <>
            {below}
            {rootId === null ? <NextRow bot={b.bot} /> : null}
          </>
        }
      />
    </div>
  )
}
