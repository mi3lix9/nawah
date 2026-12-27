// A conversation: its top bar (or the selection's), its messages, and the composer or what stands in its place.
import { blockedPartner, firstUnread, isWorkspace, roomOfConversation, shownName } from "@nawah/client"
import { useEffect, useMemo, useRef } from "react"
import { getUi, openSheet, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Empty, Failed } from "../../ui/index.ts"
import { NextCapsule } from "../agents/NextCapsule.tsx"
import { BotChatHeader, BotThreadsPage, NeedsYouStrip } from "../bot/chat.tsx"
import { botOfChat, isBotThreads } from "../bot/mode.ts"
import { FirstBar } from "../onboarding/FirstBar.tsx"
import { PostsList } from "../forum/Forum.tsx"
import { GroupStart, newGroupOf } from "../group/GroupStart.tsx"
import { AskClosed, AskComposer } from "../summaries/AskComposer.tsx"
import { privateRows } from "../summaries/PrivateMessages.tsx"
import { Composer } from "./Composer.tsx"
import { retrySend } from "./composer/send.ts"
import { Gate } from "./Gate.tsx"
import { ConversationHeader } from "./Header.tsx"
import { loadOlder, PAGE, useOpenConversation } from "./load.ts"
import { messageRows, shownMessages, useSentCount, useTailRows } from "./MessageList.tsx"
import { TalkSkeleton } from "./TalkSkeleton.tsx"
import { OneMessageNote, RequestGate, useRequest } from "./Request.tsx"
import { Scroller } from "./Scroller.tsx"
import { SelectBar, SelectTools, useSelected } from "./select.tsx"
import { Talk, TalkSpace } from "./Talk.tsx"
import { BackPill } from "./topbar.tsx"

/** In place of the composer, in a chat with someone I blocked. */
const BlockedBar = ({ personId, name }: { personId: string; name: string }) => (
  <Gate title={t("talk.blockedTitle", { name })} text={t("talk.blockedText")}>
    <Button variant="main" onClick={() => openSheet({ _tag: "ConfirmBlock", personId, name, block: false })}>
      {t("blocked.unblock")}
    </Button>
  </Gate>
)

/** Over the composer while the connection is gone; what couldn't be sent goes by itself once it is back. */
export const OfflineNote = () => {
  const session = useSession()
  const { connection } = useSessionState()
  const offline = connection === "offline"
  const was = useRef(offline)
  useEffect(() => {
    if (was.current && connection === "online")
      for (const p of Object.values(getUi().pending)) if (p.failed) retrySend(session, p.clientId)
    if (connection !== "connecting") was.current = offline
  }, [connection])
  if (!offline) return null
  return (
    <div role="status" className="glass mx-3 mb-2 flex min-h-13 items-center gap-3 rounded-card px-4 py-2">
      <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-pill bg-warn" />
      <span className="flex min-w-0 flex-1 flex-col text-sub">
        <b className="font-semibold">{t("talk.offlineTitle")}</b>
        <span className="text-ink-2">{t("talk.offlineText")}</span>
      </span>
    </div>
  )
}

/** Scrolling up past the loaded pages loads the next older one, one at a time, until there's none. */
const useLoadOlder = (conversationId: string) => {
  const session = useSession()
  const state = useRef({ busy: false, done: false })
  return () => {
    const s = state.current
    const first = session.getState().store.messages[conversationId]?.[0]
    if (s.busy || s.done || !first || first.seq <= 1) return
    s.busy = true
    loadOlder(session, conversationId, first.seq).then(
      (n) => ((s.busy = false), (s.done = n === 0)),
      () => (s.busy = false),
    )
  }
}

/** Nothing said yet: a Group with only me in it needs people first. */
const Nothing = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const view = store.conversations[conversationId]
  const groupId = view?.conversation.groupId
  const alone = groupId && view.members.people.length <= 1 && !isWorkspace(store)
  return (
    <div className="glass m-auto rounded-sheet">
      <Empty
        icon="chat"
        title={t("talk.emptyTitle")}
        text={t(alone ? "talk.emptyGroup" : "talk.emptyText")}
        action={
          alone ? (
            <Button variant="main" onClick={() => openSheet({ _tag: "AddMembers", groupId })}>
              {t("talk.invite")}
            </Button>
          ) : null
        }
      />
    </div>
  )
}

export const ConversationPane = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const { unread, ready, failed, retry } = useOpenConversation(conversationId)
  const selected = useSelected("main", conversationId)
  const tail = useTailRows(conversationId, null)
  const sent = useSentCount(conversationId, null)
  const opened = useRef({ conversationId, sent })
  if (opened.current.conversationId !== conversationId) opened.current = { conversationId, sent }
  const gone = useUi((u) => u.goneIds)
  const onTop = useLoadOlder(conversationId)
  const view = store.conversations[conversationId]
  const list = store.messages[conversationId]
  const me = store.me?.person.id ?? null
  const { approvals, followUps } = store
  const only = store.summaries.privateMessages[conversationId]
  // Every live event draws this again; the rows only when what they show has changed.
  const rows = useMemo(() => {
    if (!list || !unread) return []
    const shown = shownMessages(store, list, gone)
    // What arrives while I'm here isn't new to me: the count stays as it opened.
    const until = list.filter((m) => m.seq <= unread.until)
    const divider = firstUnread(until, unread.seq, me)
    const own = privateRows(
      store,
      conversationId,
      shown,
      divider && { ...divider, readSeq: unread.seq },
      // A full page, so there may be more above it.
      list.length >= PAGE,
    )
    return [
      ...messageRows(shown, {
        conversationId,
        context: "main",
        me,
        unread: divider,
        readSeq: unread.seq,
        above: own.above,
      }),
      ...own.end,
    ]
  }, [conversationId, list, unread, gone, me, approvals, followUps, only])

  const request = useRequest(view)
  const starting = newGroupOf(store, conversationId) !== null
  const end = starting
    ? [
        ...tail,
        {
          key: "start",
          node: (
            <div className="mx-auto w-full max-w-column px-3">
              <GroupStart conversationId={conversationId} />
            </div>
          ),
        },
      ]
    : tail

  if (isBotThreads(store, conversationId)) return <BotThreadsPage conversationId={conversationId} />
  const bot = view?.conversation.kind === "bot-chat" ? botOfChat(store, conversationId) : undefined
  const forum = roomOfConversation(store, conversationId)?.kind === "forum"
  const blocked = view ? blockedPartner(store, view.conversation.kind, view.members.people) : null
  const { box, closed } = followUps
  const asking = box?.conversationId === conversationId ? box : null
  return (
    <Talk
      label={t("conversation")}
      head={
        selected ? (
          <SelectBar count={selected.length} />
        ) : !view ? (
          <TalkSkeleton.Bar conversationId={conversationId} />
        ) : bot ? (
          <>
            <BotChatHeader conversationId={conversationId} back={<BackPill />} />
            <NeedsYouStrip bot={bot} />
            <NextCapsule bot={bot.bot} />
          </>
        ) : (
          <ConversationHeader view={view} />
        )
      }
      foot={
        selected ? (
          <SelectTools list={selected} />
        ) : forum || !view ? null : (
          <>
            {closed?.bot.conversationId === conversationId && !asking ? <AskClosed {...closed} /> : null}
            {blocked ? (
              <BlockedBar personId={blocked.person.id} name={shownName(blocked.person)} />
            ) : request && request.side !== "new" ? (
              <RequestGate conversationId={conversationId} request={request} />
            ) : asking ? (
              <AskComposer key={`${conversationId} ${asking.botId}`} bot={asking} />
            ) : (
              <>
                <OfflineNote />
                <FirstBar conversationId={conversationId} />
                {request ? <OneMessageNote name={request.name} /> : null}
                <Composer conversationId={conversationId} threadRootId={null} />
              </>
            )}
          </>
        )
      }
    >
      {(insets) =>
        failed ? (
          <TalkSpace insets={insets}>
            <div className="glass m-auto rounded-sheet">
              <Failed title={t("talk.failedTitle")} text={t("talk.failedText")} onRetry={retry} />
            </div>
          </TalkSpace>
        ) : !ready || !view ? (
          <TalkSkeleton insets={insets} />
        ) : forum ? (
          <PostsList conversationId={conversationId} insets={insets} />
        ) : rows.length + end.length === 0 ? (
          <TalkSpace insets={insets}>
            <Nothing conversationId={conversationId} />
          </TalkSpace>
        ) : (
          <Scroller
            pane="main"
            insets={insets}
            label={t("body.messages")}
            rows={end.length > 0 ? [...rows, ...end] : rows}
            sent={sent}
            wrote={sent !== opened.current.sent}
            onTop={onTop}
          />
        )
      }
    </Talk>
  )
}
