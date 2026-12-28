// A Bot chat with Threads: the open Thread full width, or the start screen, where the first message makes one.
import { lastActiveRoot, sameId } from "@nawah/client"
import type { BotWithStatus } from "@nawah/contracts"
import { Fragment, useEffect, useRef } from "react"
import { getUi, setUi, useUi } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, KeepLive } from "../../../ui/index.ts"
import { Composer } from "../../conversation/Composer.tsx"
import { OfflineNote } from "../../conversation/OfflineNote.tsx"
import { focusComposer, sendText } from "../../conversation/composer/send.ts"
import { useTailRows } from "../../conversation/MessageList.tsx"
import { BotAvatar } from "../../shell/avatars.tsx"
import { loadThreads } from "../../thread/actions.ts"
import { ThreadPanel } from "../../thread/ThreadPanel.tsx"
import { homeLine } from "../home.ts"
import { botOfChat } from "../mode.ts"
import { ownerOf } from "../turn/steps.ts"
import { isWaitingRow } from "../turn/Waiting.tsx"
import { BotHeader } from "./Header.tsx"
import { NeedsYou } from "./NeedsYou.tsx"

/** Who the Bot is, and three ways to begin. */
const Start = ({ conversationId, bot: b }: { conversationId: string; bot: BotWithStatus }) => {
  const session = useSession()
  const { store } = useSessionState()
  // What waits is said in its own Thread.
  const tail = useTailRows(conversationId, null).filter((r) => !isWaitingRow(r.key))
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  const { owner } = ownerOf(store, b.bot.id)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <KeepLive />
      <div className="mx-auto flex w-full max-w-column flex-1 flex-col gap-3 p-4">
        <div className="mx-auto flex w-full max-w-110 flex-col items-center gap-1.5 rounded-card bg-bubble px-4 py-6 text-center text-bubble-ink">
          <BotAvatar bot={b.bot} size={64} live />
          <h2 className="m-0 mt-2 text-title font-bold">{t("chat.start")}</h2>
          <p className="m-0 text-sub text-muted">{t("chat.startSub")}</p>
          <div className="mt-3 flex w-full flex-col gap-2">
            {(["chat.idea1", "chat.idea2"] as const).map((idea) => (
              <Button key={idea} wide onClick={() => sendText(session, conversationId, t(idea))}>
                {t(idea)}
              </Button>
            ))}
            {/* This one needs its end written first. */}
            <Button
              wide
              onClick={() => {
                setUi((u) => ({ drafts: { ...u.drafts, [conversationId]: `${t("chat.idea3Draft")} ` } }))
                focusComposer(conversationId)
              }}
            >
              {t("chat.idea3")}
            </Button>
          </div>
          <p className="m-0 mt-2 text-meta text-muted">
            {mine ? homeLine(store, b.bot) : t("chat.ownerSees", { owner, bot: iso(b.bot.displayName) })}
          </p>
        </div>
        {tail.map((r) => (
          <Fragment key={r.key}>{r.node}</Fragment>
        ))}
      </div>
    </div>
  )
}

/** Opening the chat opens its last active Thread, once per visit, and loads the list of them. */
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
    if (root) setUi({ threadRootId: root.id, threadRename: null })
  }, [conversationId, messages])
}

export const BotThreadsPage = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const rootId = useUi((u) => u.threadRootId)
  useOpenLastThread(conversationId)
  const b = botOfChat(store, conversationId)
  if (!b) return null
  const header = <BotHeader bot={b} conversationId={conversationId} rootId={rootId} />
  const waits = <NeedsYou bot={b} conversationId={conversationId} />
  return (
    <section aria-label={t("conversation")} data-bot-chat="threads" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {rootId ? (
        <ThreadPanel rootId={rootId} full={{ header, above: waits }} />
      ) : (
        <>
          {header}
          <Start conversationId={conversationId} bot={b} />
          <div className="mx-auto flex w-full max-w-column flex-col">
            {waits}
            <OfflineNote />
            <Composer
              conversationId={conversationId}
              threadRootId={null}
              placeholder={t("chat.ask", { bot: b.bot.displayName })}
            />
          </div>
        </>
      )}
    </section>
  )
}
