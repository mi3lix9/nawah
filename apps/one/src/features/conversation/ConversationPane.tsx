// A conversation: its top bar (or the selection's), its messages, and the composer or what stands in its place.
import { blockedPartner, firstUnread, isHomeGroup, roomOfConversation, shownName } from "@nawah/client"
import { useEffect, useMemo, useRef, useState } from "react"
import { backToChats, closeSide } from "../../app/nav.ts"
import { later } from "../../app/later.tsx"
import { openSheet, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Empty, Failed } from "../../ui/index.ts"
import { useAnnounced } from "../announce/useAnnounced.ts"
import { BotHeader } from "../bot/chat/Header.tsx"
import { NeedsYou } from "../bot/chat/NeedsYou.tsx"
import { boxStop } from "../bot/chat/Stop.tsx"
import { BotThreadsPage } from "../bot/chat/Page.tsx"
import { botOfChat, isBotThreads } from "../bot/mode.ts"
import { FirstBar } from "../onboarding/FirstBar.tsx"
import { GroupStart, newGroupOf } from "../group/GroupStart.tsx"
import { AskClosed, AskComposer } from "../summaries/AskComposer.tsx"
import { privateRows } from "../summaries/PrivateMessages.tsx"
import { Composer } from "./Composer.tsx"
import { Gate } from "./Gate.tsx"
import { ConversationHeader } from "./Header.tsx"
import { useOpenConversation } from "./load.ts"
import { messageRows, useSentCount, useTailRows } from "./MessageList.tsx"
import { shownMessages } from "./onScreen.ts"
import { loadOlder, PAGE } from "./pages.ts"
import { TalkSkeleton } from "./TalkSkeleton.tsx"
import { OfflineNote } from "./OfflineNote.tsx"
import { ConsentStrip } from "../consent/Notices.tsx"
import { OneMessageNote, RequestGate, useRequest } from "./Request.tsx"
import { Scroller } from "./Scroller.tsx"
import { SelectBar, SelectTools, useSelected } from "./select.tsx"
import { Talk, TalkSpace } from "./Talk.tsx"

const PostsList = later(() => import("../forum/Forum.tsx").then((m) => m.PostsList))

/** In place of the composer, in a chat with someone I blocked. */
const BlockedBar = ({ personId, name }: { personId: string; name: string }) => (
  <Gate title={t("talk.blockedTitle", { name })} text={t("talk.blockedText")}>
    <Button variant="main" onClick={() => openSheet({ _tag: "ConfirmBlock", personId, name, block: false })}>
      {t("blocked.unblock")}
    </Button>
  </Gate>
)

/** The other person of this Chat deleted their account: what I wrote stays, and nobody reads more. */
const GoneBar = () => <Gate title={t("talk.goneAccount")} text={t("talk.goneAccountText")} />

/**
 * Scrolling up past the loaded pages loads the next older one, one at a time, until there's none. With `none` of the loaded
 * messages left to show (all deleted for me), the older ones come by themselves.
 */
const useOlder = (conversationId: string, none: boolean) => {
  const session = useSession()
  const list = useSessionState().store.messages[conversationId]
  const busy = useRef(false)
  const [end, setEnd] = useState(false)
  const [failed, setFailed] = useState(false)
  /** The oldest message here, or that was here last: the list may be empty by now. */
  const oldest = useRef(Infinity)
  oldest.current = list?.[0]?.seq ?? oldest.current
  const more = !end && oldest.current > 1 && oldest.current < Infinity
  const load = () => {
    if (busy.current || !more) return
    busy.current = true
    setFailed(false)
    loadOlder(session, conversationId, oldest.current)
      .then(
        (n) => n === 0 && setEnd(true),
        () => setFailed(true),
      )
      .finally(() => (busy.current = false))
  }
  const looking = none && more
  useEffect(() => {
    if (looking && !failed) load()
  }, [looking, failed, list])
  return { load, looking, failed: looking && failed }
}

/** In the place of a chat that went away while it was open: a request taken back, a Room I can't see any more. */
const Gone = ({ room }: { room: boolean }) => (
  <div className="glass m-auto max-w-full rounded-sheet">
    <Empty
      icon={room ? "lock" : "chat"}
      title={t(room ? "gs.roomClosed" : "talk.goneTitle")}
      text={t(room ? "gs.roomClosedText" : "talk.goneText")}
      action={
        <Button variant="main" onClick={backToChats}>
          {t("common.backToChats")}
        </Button>
      }
    />
  </div>
)

/** Nothing said yet: a Group with only me in it needs people first. */
const Nothing = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const view = store.conversations[conversationId]
  const groupId = view?.conversation.groupId
  const alone = groupId && view.members.people.length <= 1 && !isHomeGroup(store, groupId)
  return (
    <div className="glass m-auto max-w-full rounded-sheet">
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
  const forum = roomOfConversation(store, conversationId)?.kind === "forum"
  const botPage = isBotThreads(store, conversationId)
  const { unread, ready, failed, retry, gone: went, onSeen } = useOpenConversation(conversationId, forum || botPage)
  // A Bot chat with Threads: the open Thread says its own.
  useAnnounced(botPage ? null : conversationId, null)
  useEffect(() => {
    // A Thread or a list beside it goes with it.
    if (went) closeSide()
  }, [went !== null])
  const selected = useSelected("main", conversationId)
  const tail = useTailRows(conversationId, null, store.messages[conversationId]?.at(-1))
  const sent = useSentCount(conversationId, null)
  const opened = useRef({ conversationId, sent })
  if (opened.current.conversationId !== conversationId) opened.current = { conversationId, sent }
  const gone = useUi((u) => u.goneIds)
  const view = store.conversations[conversationId]
  const list = store.messages[conversationId]
  const me = store.me?.person.id ?? null
  const { followUps } = store
  const only = store.summaries.privateMessages[conversationId]
  // Every live event draws this again; the rows only when what they show has changed.
  const rows = useMemo(() => {
    if (!list || !unread) return []
    const shown = shownMessages(list, gone)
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
  }, [conversationId, list, unread, gone, me, followUps, only])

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

  const older = useOlder(conversationId, ready && !forum && rows.length === 0)

  if (botPage) return <BotThreadsPage conversationId={conversationId} />
  const bot = view?.conversation.kind === "bot-chat" ? botOfChat(store, conversationId) : undefined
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
          <BotHeader bot={bot} conversationId={conversationId} rootId={null} />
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
            {view.conversation.kind === "chat" && view.members.people.some((p) => p.person.deleted) ? (
              <GoneBar />
            ) : blocked ? (
              <BlockedBar personId={blocked.person.id} name={shownName(blocked.person)} />
            ) : request && request.side !== "new" ? (
              <RequestGate conversationId={conversationId} request={request} />
            ) : asking ? (
              <AskComposer key={`${conversationId} ${asking.botId}`} bot={asking} />
            ) : (
              <>
                {bot ? <NeedsYou bot={bot} conversationId={conversationId} /> : null}
                <OfflineNote />
                <FirstBar conversationId={conversationId} />
                {request ? <OneMessageNote name={request.name} /> : null}
                <ConsentStrip conversationId={conversationId} />
                <Composer
                  conversationId={conversationId}
                  threadRootId={null}
                  idle={boxStop(store, bot, conversationId, "main", conversationId)}
                />
              </>
            )}
          </>
        )
      }
    >
      {(insets) =>
        went ? (
          <TalkSpace insets={insets}>
            <Gone room={went.conversation.kind === "room"} />
          </TalkSpace>
        ) : failed || older.failed ? (
          <TalkSpace insets={insets}>
            <div className="glass m-auto max-w-full rounded-sheet">
              <Failed title={t("talk.failedTitle")} text={t("talk.failedText")} onRetry={failed ? retry : older.load} />
            </div>
          </TalkSpace>
        ) : !ready || !view || older.looking ? (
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
            early={view.conversation.kind !== "room"}
            onTop={older.load}
            onSeen={onSeen}
          />
        )
      }
    </Talk>
  )
}
