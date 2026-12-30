// A Thread: the first message, its replies and a composer, in the side pane, or as the page itself in a Bot chat with
// Threads (`full`). A Bot answers here: each reply carries what it did, and Approvals sit in place.
import { botOwnerId, channelById, makeReadMarker, sameId, streamingKey } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { closeSide } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { getUi, setUi, useUi } from "../../app/ui.ts"
import { useVisible } from "../../app/visible.ts"
import { threadName } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Failed, IconButton, Parts, useToast } from "../../ui/index.ts"
import { useAnnounced } from "../announce/useAnnounced.ts"
import { OwnerBar, TeamRunCapsule, TeamRunSheet, useTeamRunOpen } from "../agents/ThreadBars.tsx"
import { boxStop } from "../bot/chat/Stop.tsx"
import { botOfChat, isBotThreads } from "../bot/mode.ts"
import { threadKey } from "../conversation/composer/send.ts"
import { Composer } from "../conversation/Composer.tsx"
import { OfflineNote } from "../conversation/OfflineNote.tsx"
import { CountLine } from "../conversation/message/lines.tsx"
import { messageRows, useSentCount, useTailRows } from "../conversation/MessageList.tsx"
import { MessageRow } from "../conversation/MessageRow.tsx"
import { readTo, shownMessages, shownRoot } from "../conversation/onScreen.ts"
import { PinLine, PinsList, placeName } from "../conversation/pins/Pins.tsx"
import { Scroller } from "../conversation/Scroller.tsx"
import { SelectBar, SelectTools, useSelected } from "../conversation/select.tsx"
import { Talk, TalkSpace } from "../conversation/Talk.tsx"
import { TalkSkeleton } from "../conversation/TalkSkeleton.tsx"
import { BarGlass, SearchHere, TopBar } from "../conversation/topbar.tsx"
import { PostCard } from "../channels/PostCard.tsx"
import { PostTagsBar } from "../forum/Forum.tsx"
import { markThreadRead, useThreadActions } from "./actions.ts"
import { findRoot, loadOlderReplies, loadThread, REPLIES } from "./load.ts"
import { ClosedBanner, ThreadMenuButton, ThreadMutedMark } from "./threads.tsx"

/** Loads the thread on open, and keeps it read while its newest reply is on screen, a Bot's reply again once it finishes. */
const useOpenThread = (rootId: string, root: ChatMessage | undefined) => {
  const session = useSession()
  const { store } = useSessionState()
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  // Opened by its link, its conversation may arrive after it: then the root has a list to go into.
  const waiting = root ? null : Object.keys(store.messages).join()
  useEffect(() => {
    setFailed(false)
    loadThread(session, rootId).catch(() => setFailed(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, rootId, waiting, tries])
  const visible = useVisible()
  const shouldMark = useRef(makeReadMarker())
  /** The newest reply on screen now; null: the list isn't. */
  const newest = useRef<number | null>(null)
  useEffect(() => {
    shouldMark.current = makeReadMarker()
    newest.current = null
  }, [session, rootId])
  const unread = store.threadUnread[rootId] === true
  const replies = store.threads[rootId]
  // The root too: a task's root is itself a Bot's reply.
  const messages = [...(root ? [root] : []), ...(replies ?? [])]
  const writing = streamingKey(messages)
  const loaded = replies !== undefined
  const look = useRef(() => {})
  look.current = () => {
    const { store } = session.getState()
    const list = store.threads[rootId]
    if (!list) return
    if (visible) {
      const { goneIds } = getUi()
      const shows = (m: ChatMessage) => shownMessages([m], goneIds).length > 0
      // The server only knows a Thread as read to its end.
      if (newest.current === null || readTo(list, newest.current, shows) < (list.at(-1)?.seq ?? 0)) return
    }
    const now = findRoot(store, rootId)
    if (
      shouldMark.current({
        messages: [...(now ? [now] : []), ...list],
        visible,
        unread: store.threadUnread[rootId] === true,
      })
    )
      markThreadRead(session, rootId)
  }
  // `writing` stands for the messages: it moves when a reply starts or finishes, not as its text arrives.
  useEffect(() => look.current(), [session, rootId, unread, loaded, writing, visible])
  const onSeen = useCallback((seq: number | null) => {
    newest.current = seq
    if (seq !== null) look.current()
  }, [])

  // Older replies come as the reader nears the first one here.
  const older = useRef({ busy: false })
  const [whole, setWhole] = useState(false)
  const count = replies?.length ?? 0
  // Fewer than a page: they all came at once.
  const complete = whole || count < REPLIES
  const onTop = () => {
    if (older.current.busy || complete) return
    older.current.busy = true
    loadOlderReplies(session, rootId)
      .then(
        (n) => n === 0 && setWhole(true),
        () => {},
      )
      .finally(() => (older.current.busy = false))
  }
  return { failed: failed && !loaded, retry: () => setTries((n) => n + 1), onSeen, onTop, complete }
}

/** The name's field, in its place in the bar. */
const RenameForm = ({ rootId, value }: { rootId: string; value: string }) => {
  const act = useThreadActions()
  // The current name starts selected, so typing replaces it.
  const ref = useRef<HTMLInputElement | null>(null)
  useEffect(() => ref.current?.select?.(), [])
  return (
    <BarGlass>
      <form
        className="flex min-w-0 flex-1 items-center gap-1 ps-1"
        onSubmit={(e) => {
          e.preventDefault()
          act.submitRename(rootId)
        }}
      >
        <input
          ref={ref}
          aria-label={t("thread.name")}
          maxLength={120}
          dir="auto"
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          className="h-hit min-w-0 flex-1 rounded-control border border-control bg-bubble px-3 text-name text-ink outline-none focus:border-accent"
          value={value}
          onChange={(e) => setUi({ threadRename: e.currentTarget.value })}
          onKeyDown={(k) => {
            if (k.key !== "Escape") return
            k.preventDefault()
            k.stopPropagation()
            setUi({ threadRename: null })
          }}
        />
        <IconButton label={t("common.cancel")} icon="close" onClick={() => setUi({ threadRename: null })} />
        <IconButton label={t("settings.saveName")} icon="check" changes type="submit" className="text-accent-text" />
      </form>
    </BarGlass>
  )
}

/** Stop: the newest reply still being written here by a Bot of mine. */
const StopButton = ({ root, talk }: { root: ChatMessage | undefined; talk: ReadonlyArray<ChatMessage> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const running = [...(root ? [root] : []), ...talk]
    .reverse()
    .find(
      (m) =>
        m.kind === "bot-reply" &&
        m.streaming &&
        m.botTurnId !== null &&
        sameId(botOwnerId(store, m.authorId), store.me?.person.id),
    )
  const turnId = running?.botTurnId
  if (!running || !turnId) return null
  return (
    <Button
      className="px-3 text-danger"
      busy={busy === turnId}
      onClick={() => {
        setBusy(turnId)
        session
          .call("bots.stop", { botId: running.authorId as never, turnId: turnId as never })
          .catch((e: Error) => toast(e.message))
          .finally(() => setBusy(null))
      }}
    >
      <span aria-hidden="true" className="h-3 w-3 rounded-xs bg-current" />
      {t("header.stop")}
    </Button>
  )
}

export const ThreadPanel = ({
  rootId,
  full,
}: {
  rootId: string
  /** A Bot chat with Threads: the Thread is the page, under the Bot's own bar. */
  full?: { readonly header: ReactNode; /** Right over the composer. */ readonly above?: ReactNode }
}) => {
  const { store } = useSessionState()
  const { single } = useShell()
  const renaming = useUi((u) => u.threadRename)
  const gone = useUi((u) => u.goneIds)
  // Its Pinned list and its team run open inside this pane.
  const pinsHere = useUi((u) => u.pinsPanel?.threadRootId === rootId)
  const runHere = useTeamRunOpen(rootId)
  const selected = useSelected("thread", rootId)
  const kept = findRoot(store, rootId)
  const root = useMemo(() => kept && shownRoot(kept, gone), [kept, gone])
  const botPage = root !== undefined && isBotThreads(store, root.conversationId)
  const bot = botPage ? botOfChat(store, root.conversationId) : undefined
  const { failed, retry, onSeen, onTop, complete } = useOpenThread(rootId, root)
  // As the side pane of a Bot chat with Threads it isn't there.
  useAnnounced(botPage && !full ? null : (root?.conversationId ?? null), rootId)
  const replies = store.threads[rootId]
  const tail = useTailRows(root?.conversationId ?? "", rootId)
  const sent = useSentCount(root?.conversationId ?? "", rootId)
  const me = store.me?.person.id ?? null
  const talk = useMemo(() => shownMessages(replies ?? [], gone), [replies, gone])
  const rows = useMemo(() => {
    if (!root) return []
    return messageRows(full ? [root, ...talk] : talk, {
      conversationId: root.conversationId,
      context: "thread",
      me,
      ...(full ? {} : { after: root }),
    })
  }, [root, talk, me, full !== undefined])
  // A Bot chat with Threads shows this as its page; the side pane stays out of it.
  if (botPage && !full) return null
  if (!full && runHere && root) return <TeamRunSheet rootId={rootId} />
  if (!full && pinsHere && root) return <PinsList conversationId={root.conversationId} threadRootId={rootId} />

  const isTask = root?.kind === "bot-reply"
  // Under a Channel's post they are its comments.
  const channel = root ? channelById(store, root.channelId) : null
  const label = channel ? t("post.comments") : isTask ? t("thread.task") : t("title.thread")
  const place = root ? placeName(store, root.conversationId) : null
  const bar = selected ? (
    <SelectBar count={selected.length} />
  ) : renaming !== null && root ? (
    <RenameForm rootId={rootId} value={renaming} />
  ) : full ? (
    full.header
  ) : (
    <TopBar
      back={
        <IconButton
          label={single ? t("common.back") : isTask ? t("closeTask") : t("closeThread")}
          icon={single ? "back" : "close"}
          className="text-ink"
          onClick={closeSide}
        />
      }
      title={
        <div className="flex min-w-0 flex-1 flex-col px-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <h2 dir="auto" className="m-0 min-w-0 truncate text-name leading-tight font-semibold">
              {(root && !channel && threadName(root, store)) || label}
            </h2>
            <ThreadMutedMark rootId={rootId} />
          </span>
          <Parts
            text={channel ? channel.name : place ? t("talk.threadIn", { name: place }) : label}
            dir="auto"
            className="text-meta leading-tight text-ink-2"
          />
        </div>
      }
      pin={root ? <PinLine conversationId={root.conversationId} threadRootId={rootId} /> : undefined}
      actions={
        <>
          <StopButton root={root} talk={talk} />
          {/* Beside its chat, that one has it. Another chat or Room is two presses away by it. */}
          {single && root ? <SearchHere conversationId={root.conversationId} label={t("search.chat")} /> : null}
          {root ? <ThreadMenuButton root={root} /> : null}
        </>
      }
    />
  )
  return (
    <Talk
      label={label}
      {...(full ? { "data-thread": "full" } : {})}
      head={
        <>
          {bar}
          {root && !full ? <OwnerBar root={root} /> : null}
          {root ? <TeamRunCapsule root={root} /> : null}
          <PostTagsBar root={root} />
          <ClosedBanner root={root} />
        </>
      }
      foot={
        selected ? (
          <SelectTools list={selected} />
        ) : root ? (
          <>
            {full?.above}
            {/* Beside a chat, the chat says it. */}
            {single || full ? <OfflineNote /> : null}
            <Composer
              conversationId={root.conversationId}
              threadRootId={rootId}
              // A Bot's Thread is the conversation: no "Reply in Thread".
              {...(botPage
                ? {
                    placeholder: t("placeholder.botThread", { name: bot?.bot.displayName ?? "" }),
                    idle: boxStop(store, bot, root.conversationId, rootId, threadKey(rootId)),
                  }
                : channel
                  ? { placeholder: t("post.writeComment") }
                  : {})}
            />
          </>
        ) : null
      }
    >
      {(insets) =>
        failed ? (
          <TalkSpace insets={insets}>
            <div className="glass m-auto max-w-full rounded-sheet">
              <Failed title={t("talk.failedTitle")} text={t("talk.failedText")} onRetry={retry} />
            </div>
          </TalkSpace>
        ) : !root || !replies ? (
          <TalkSkeleton insets={insets} />
        ) : (
          <Scroller
            pane="thread"
            insets={insets}
            label={t(full ? "body.messages" : "repliesList")}
            sent={sent}
            onSeen={onSeen}
            onTop={onTop}
            rows={[...rows, ...tail]}
            head={
              full ? null : (
                <>
                  {channel ? (
                    <PostCard m={root} channel={channel} quote />
                  ) : (
                    <div className="-mx-3">
                      <MessageRow
                        message={root}
                        conversationId={root.conversationId}
                        context="root"
                        previous={null}
                        newest={talk.length === 0}
                      />
                    </div>
                  )}
                  <CountLine>
                    {channel && talk.length === 0
                      ? t("post.noComments")
                      : t(channel ? "channel.comments" : "replies.count", {
                          count: complete ? talk.length : Math.max(talk.length, root.replyCount),
                        })}
                  </CountLine>
                </>
              )
            }
          />
        )
      }
    </Talk>
  )
}
