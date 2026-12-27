// A Thread: the first message, its replies and a composer, in the side pane, or as the page itself in a Bot chat with
// Threads (`full`). A Bot answers here: each reply carries what it did, and Approvals sit in place.
import { botOwnerId, channelById, makeReadMarker, sameId, streamingKey } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { closeSide } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { useVisible } from "../../app/visible.ts"
import { threadName } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Failed, IconButton, useToast } from "../../ui/index.ts"
import { OwnerBar, TeamRunCapsule, TeamRunSheet, useTeamRunOpen } from "../agents/ThreadBars.tsx"
import { botOfChat, isBotThreads } from "../bot/mode.ts"
import { Composer } from "../conversation/Composer.tsx"
import { CountLine } from "../conversation/message/lines.tsx"
import { messageRows, shownMessages, useSentCount, useTailRows } from "../conversation/MessageList.tsx"
import { MessageRow } from "../conversation/MessageRow.tsx"
import { PinLine, PinsList, placeName } from "../conversation/pins/Pins.tsx"
import { Scroller } from "../conversation/Scroller.tsx"
import { SelectBar, SelectTools, useSelected } from "../conversation/select.tsx"
import { Talk, TalkSpace } from "../conversation/Talk.tsx"
import { TalkSkeleton } from "../conversation/TalkSkeleton.tsx"
import { BarGlass, TopBar } from "../conversation/topbar.tsx"
import { PostCard } from "../channels/PostCard.tsx"
import { PostTagsBar } from "../forum/Forum.tsx"
import { findRoot, loadThread, markThreadRead, useThreadActions } from "./actions.ts"
import { ClosedBanner, ThreadMenuButton, ThreadMutedMark } from "./threads.tsx"

/** Loads the thread on open, and keeps it read while it's open and visible, a Bot's reply again once it finishes. */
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
  useEffect(() => {
    shouldMark.current = makeReadMarker()
  }, [session, rootId])
  const unread = store.threadUnread[rootId] === true
  const replies = store.threads[rootId]
  // The root too: a task's root is itself a Bot's reply.
  const messages = [...(root ? [root] : []), ...(replies ?? [])]
  const writing = streamingKey(messages)
  const loaded = replies !== undefined
  useEffect(() => {
    if (loaded && shouldMark.current({ messages, visible, unread })) markThreadRead(session, rootId)
    // `writing` stands for the messages: it moves when a reply starts or finishes, not as its text arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, rootId, unread, loaded, writing, visible])
  return { failed: failed && !loaded, retry: () => setTries((n) => n + 1) }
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
        <IconButton label={t("settings.saveName")} icon="check" type="submit" className="text-accent-text" />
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
  full?: { readonly header: ReactNode; readonly below?: ReactNode }
}) => {
  const { store } = useSessionState()
  const { single } = useShell()
  const renaming = useUi((u) => u.threadRename)
  const gone = useUi((u) => u.goneIds)
  // Its Pinned list and its team run open inside this pane.
  const pinsHere = useUi((u) => u.pinsPanel?.threadRootId === rootId)
  const runHere = useTeamRunOpen(rootId)
  const selected = useSelected("thread", rootId)
  const root = findRoot(store, rootId)
  const botPage = root !== undefined && isBotThreads(store, root.conversationId)
  const { failed, retry } = useOpenThread(rootId, root)
  const replies = store.threads[rootId]
  const tail = useTailRows(root?.conversationId ?? "", rootId)
  const sent = useSentCount(root?.conversationId ?? "", rootId)
  const me = store.me?.person.id ?? null
  const { approvals } = store
  const talk = useMemo(() => shownMessages(store, replies ?? [], gone), [replies, gone, approvals])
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
              {(root && !channel && threadName(root)) || label}
            </h2>
            <ThreadMutedMark rootId={rootId} />
          </span>
          <span dir="auto" className="truncate text-meta leading-tight text-ink-2">
            {channel ? channel.name : place ? t("talk.threadIn", { name: place }) : label}
          </span>
        </div>
      }
      pin={root ? <PinLine conversationId={root.conversationId} threadRootId={rootId} /> : undefined}
      actions={
        <>
          <StopButton root={root} talk={talk} />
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
          {full?.below}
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
          <Composer
            conversationId={root.conversationId}
            threadRootId={rootId}
            // A Bot's Thread is the conversation: no "Reply in Thread".
            {...(botPage
              ? {
                  placeholder: t("placeholder.botThread", {
                    name: botOfChat(store, root.conversationId)?.bot.displayName ?? "",
                  }),
                }
              : channel
                ? { placeholder: t("post.writeComment") }
                : {})}
          />
        ) : null
      }
    >
      {(insets) =>
        failed ? (
          <TalkSpace insets={insets}>
            <div className="glass m-auto rounded-sheet">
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
                      : t(channel ? "channel.comments" : "replies.count", { count: talk.length })}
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
