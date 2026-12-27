// A Thread: the root, its replies and a composer, in the side pane, or full width in a threads-mode Bot chat (`full`). A Bot answers here: each reply carries its turn's steps, approval cards sit in place.
import { botOwnerId, channelById, deletedGone, makeReadMarker, sameId, streamingKey } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useMobile } from "../../app/layout.ts"
import { closeSide } from "../../app/nav.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { useVisible } from "../../app/visible.ts"
import { threadName } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, IconButton, useToast } from "../../ui/index.ts"
import { Composer } from "../conversation/Composer.tsx"
import { DayDivider } from "../conversation/message/parts.tsx"
import { messageRows, useTailRows } from "../conversation/MessageList.tsx"
import { MessageRow } from "../conversation/MessageRow.tsx"
import { Scroller } from "../conversation/Scroller.tsx"
import { SelectBar, useSelected } from "../conversation/select.tsx"
import { botOfChat, isBotThreads } from "../bot/mode.ts"
import { NoRows } from "../bot/settings/parts.tsx"
import { PostCard } from "../channels/PostCard.tsx"
import { findRoot, loadThread, markThreadRead, useThreadActions } from "./actions.ts"
import { ClosedBanner, ThreadMenuButton } from "./threads.tsx"
import { PostTagsBar } from "../forum/Forum.tsx"
import { PinCapsule, PinsList } from "../conversation/pins/Pins.tsx"
import { OwnerBar, TeamRunCapsule, TeamRunSheet, useTeamRunOpen } from "../agents/ThreadBars.tsx"

/** Loads the thread on open, and keeps it read while it's open and visible, a Bot's reply again once it finishes. */
const useOpenThread = (rootId: string, root: ChatMessage | undefined) => {
  const session = useSession()
  const { store } = useSessionState()
  const [error, setError] = useState<string | null>(null)
  // Opened by its link, its conversation may arrive after it: then the root has a list to go into.
  const waiting = root ? null : Object.keys(store.messages).join()
  const load = () => {
    setError(null)
    loadThread(session, rootId).catch((e: Error) => setError(e.message))
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, rootId, waiting])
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
  return { error, retry: load }
}

/** The rename field, in place of the thread's title. */
export const RenameForm = ({ rootId, value }: { rootId: string; value: string }) => {
  const act = useThreadActions()
  // The current name starts selected, so typing replaces it.
  const ref = useRef<HTMLInputElement | null>(null)
  useEffect(() => ref.current?.select?.(), [])
  return (
    <form
      className="flex min-w-0 flex-1 items-center gap-1"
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
        autoFocus
        className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--bg)] px-2 text-[15px] outline-none focus:border-[var(--accent)]"
        value={value}
        onChange={(e) => setUi({ threadRename: e.currentTarget.value })}
        onKeyDown={(k) => k.key === "Escape" && setUi({ threadRename: null })}
      />
      <IconButton label={t("settings.saveName")} icon="check" type="submit" disabled={value.trim().length > 120} />
    </form>
  )
}

/** Stop: the newest reply still streaming here from a Bot I own. */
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
      variant="danger"
      className="h-8 px-3"
      disabled={busy === turnId}
      onClick={() => {
        setBusy(turnId)
        session
          .call("bots.stop", { botId: running.authorId as never, turnId: turnId as never })
          .catch((e: Error) => toast(e.message))
          .finally(() => setBusy(null))
      }}
    >
      <span className="h-2.5 w-2.5 rounded-sm bg-[var(--danger)]" />
      {t("header.stop")}
    </Button>
  )
}

export const ThreadPanel = ({
  rootId,
  full,
}: {
  rootId: string
  /** A threads-mode Bot chat: the thread is the page, full width under its own header, centred like a chat. */
  full?: { readonly header: ReactNode; /** Right over the composer. */ readonly above?: ReactNode }
}) => {
  const { store } = useSessionState()
  const renaming = useUi((u) => u.threadRename)
  // The thread's Pinned list opens inside its panel: the panel is already this side's one sheet.
  const pinsHere = useUi((u) => u.pinsPanel?.threadRootId === rootId)
  const runHere = useTeamRunOpen(rootId)
  const mobile = useMobile()
  const selected = useSelected("thread", rootId)
  const root = findRoot(store, rootId)
  // A threads-mode Bot chat shows its thread as its page; the side panel stays out of it.
  const botPage = root !== undefined && isBotThreads(store, root.conversationId)
  const load = useOpenThread(rootId, root)
  const replies = store.threads[rootId]
  const tail = useTailRows(root?.conversationId ?? "", rootId)
  if (botPage && !full) return null
  // Under a Channel's post they are its comments.
  const channel = root ? channelById(store, root.channelId) : null
  const isTask = root?.kind === "bot-reply"
  const talk = (replies ?? []).filter((m) => m.kind !== "bot-step" && !deletedGone(m))
  const column = full ? "mx-auto w-full max-w-3xl" : null
  const label = channel ? t("post.comments") : isTask ? t("thread.task") : t("title.thread")
  const renameForm = renaming !== null && root ? <RenameForm rootId={rootId} value={renaming} /> : null

  const header = selected ? (
    <SelectBar list={selected} glass={full !== undefined} />
  ) : full ? (
    renameForm ? (
      <header className="flex items-center gap-2 border-b border-[var(--rule)] px-4 py-2.5">{renameForm}</header>
    ) : (
      full.header
    )
  ) : (
    <header className="flex items-center gap-2 border-b border-[var(--rule)] px-4 py-3">
      {/* With one pane Back is where every page has it; beside the conversation it closes at its end. */}
      {mobile ? (
        <IconButton label={t("common.back")} icon="back" className="-ms-2 h-11 w-11" onClick={closeSide} />
      ) : null}
      {renameForm ?? (
        <>
          <h2 dir="auto" className="min-w-0 flex-1 truncate text-[17px] font-semibold">
            {(root && !channel && threadName(root)) || label}
          </h2>
          {root ? <ThreadMenuButton root={root} /> : null}
        </>
      )}
      <StopButton root={root} talk={talk} />
      {mobile ? null : (
        <IconButton label={isTask ? t("closeTask") : t("closeThread")} icon="close" onClick={closeSide} />
      )}
    </header>
  )

  const body =
    !root || !replies ? (
      // As tall as the messages will be: the message box stays where it belongs.
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cn("p-4", column)}>
          <NoRows load={load} empty="" />
        </div>
      </div>
    ) : full ? (
      // A full-width Bot thread reads as one chat: one list.
      <Scroller
        glass
        label={t("body.messages")}
        listClassName={cn("pt-3 pb-2", column)}
        rows={[
          ...messageRows(store, [root, ...talk], { conversationId: root.conversationId, context: "thread" }),
          ...tail,
        ]}
      />
    ) : (
      <Scroller
        glass={false}
        label={t("repliesList")}
        listClassName="pt-1 pb-2"
        head={
          <>
            {channel ? (
              <div className="p-3">
                <PostCard m={root} channel={channel} quote />
              </div>
            ) : (
              <ol aria-label={t("rootMessage")}>
                <MessageRow message={root} conversationId={root.conversationId} context="root" previous={null} />
              </ol>
            )}
            {/* "2 replies" as a chip on a rule. */}
            <ol>
              <DayDivider
                label={
                  channel
                    ? talk.length === 0
                      ? t("post.noComments")
                      : t("channel.comments", { count: talk.length })
                    : t("replies.count", { count: talk.length })
                }
              />
            </ol>
          </>
        }
        rows={[
          ...messageRows(store, talk, { conversationId: root.conversationId, context: "thread", after: root }),
          ...tail,
        ]}
      />
    )

  const composer = root ? (
    <div className={column ?? "contents"}>
      <Composer
        conversationId={root.conversationId}
        threadRootId={rootId}
        // A Bot's thread is the conversation: no "Reply in thread".
        placeholder={
          botPage
            ? t("placeholder.botThread", { name: botOfChat(store, root.conversationId)?.bot.displayName ?? "" })
            : channel
              ? t("post.writeComment")
              : undefined
        }
      />
    </div>
  ) : null

  if (full)
    return (
      <section
        aria-label={label}
        data-thread="full"
        className="glass-frame relative flex min-h-0 min-w-0 flex-1 flex-col"
      >
        {header}
        {root ? <PinCapsule conversationId={root.conversationId} threadRootId={rootId} standalone /> : null}
        {root ? <TeamRunCapsule root={root} /> : null}
        <PostTagsBar root={root} />
        <ClosedBanner root={root} />
        {body}
        {full.above ? <div className={cn("flex flex-col", column)}>{full.above}</div> : null}
        {composer}
      </section>
    )
  return (
    <section aria-label={label} className="relative flex min-h-0 flex-1 flex-col">
      {runHere && root ? (
        <TeamRunSheet rootId={rootId} />
      ) : pinsHere && root ? (
        <PinsList conversationId={root.conversationId} threadRootId={rootId} />
      ) : (
        <>
          {header}
          {root ? <PinCapsule conversationId={root.conversationId} threadRootId={rootId} standalone /> : null}
          {root ? <OwnerBar root={root} /> : null}
          {root ? <TeamRunCapsule root={root} /> : null}
          <PostTagsBar root={root} />
          <ClosedBanner root={root} />
          {body}
          {composer}
        </>
      )}
    </section>
  )
}
