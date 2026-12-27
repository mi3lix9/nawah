// The Threads of a chat, in the side pane; what can be done with one; and the line over a closed one.
import { directory, MUTE_CHOICES, type MuteFor, rowTime, type Store, threadIsUnread, whoOf } from "@nawah/client"
import { isMuted, type Message as ChatMessage } from "@nawah/contracts"
import { type ReactNode, useEffect } from "react"
import { closeSide, openSide, openThread } from "../../app/nav.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import {
  Button,
  cn,
  ContextMenu,
  type ContextMenuItem,
  Empty,
  Icon,
  IconButton,
  Menu,
  type MenuItem,
  SearchPill,
  Segmented,
  SkeletonRows,
} from "../../ui/index.ts"
import { pressRow, ringInside } from "../../ui/press.ts"
import { focusComposer } from "../conversation/composer/send.ts"
import { placeName } from "../conversation/pins/Pins.tsx"
import { SidePage } from "../conversation/SidePage.tsx"
import { WhoAvatar } from "../shell/avatars.tsx"
import { canModerateThread, threadsOf, useThreadActions } from "./actions.ts"

const threadMuted = (store: Store, rootId: string) => isMuted(store.threadMuted[rootId] ?? null, Date.now())

/** Mute with its times, or Unmute: as in a chat's own menu. */
const muteItem = (store: Store, rootId: string): MenuItem =>
  threadMuted(store, rootId)
    ? { value: "unmute", label: t("mute.unmute"), icon: "bell" }
    : {
        value: "mute",
        label: t("mute.title"),
        icon: "bellOff",
        children: MUTE_CHOICES.map((c) => ({ value: `mute:${c}`, label: t(`mute.${c}`) })),
      }
/** Runs a picked one; false when it isn't about muting. */
const pickMute = (v: string, rootId: string, act: ReturnType<typeof useThreadActions>) => {
  if (v !== "unmute" && !v.startsWith("mute:")) return false
  void act.mute(rootId, v === "unmute" ? null : (v.slice(5) as MuteFor))
  return true
}

/** Beside a muted Thread's name. */
export const ThreadMutedMark = ({ rootId }: { rootId: string }) =>
  threadMuted(useSessionState().store, rootId) ? (
    <span role="img" aria-label={t("mute.muted")} className="inline-flex shrink-0 text-muted">
      <Icon name="bellOff" size={14} />
    </span>
  ) : null

const ThreadRow = ({ root }: { root: ChatMessage }) => {
  const { store } = useSessionState()
  const act = useThreadActions()
  const fresh = threadIsUnread(store, root.id)
  const who = whoOf(directory(store), root.authorId)
  const name = act.name(root)
  return (
    <li>
      <button
        type="button"
        aria-label={[
          name,
          t("replies.count", { count: root.replyCount }),
          fresh ? t("common.unread") : null,
          threadMuted(store, root.id) ? t("mute.muted") : null,
        ]
          .filter(Boolean)
          .join(", ")}
        className={cn("flex min-h-row w-full items-center gap-3 px-3 py-2 text-start text-ink", pressRow, ringInside)}
        onClick={() => {
          if (fresh) act.markRead(root.id)
          openThread(root.id)
        }}
      >
        <WhoAvatar who={who} size={36} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span dir="auto" className={cn("line-clamp-2 text-sub wrap-anywhere", fresh && "font-bold")}>
            {root.threadClosedAt === null ? null : (
              <Icon name="lock" size={14} className="me-1 inline-block align-middle text-muted" />
            )}
            {name}
          </span>
          <span className={cn("text-meta", fresh ? "text-ink" : "text-muted")}>
            {`${t("replies.count", { count: root.replyCount })} · ${rowTime(root.lastReplyAt ?? root.createdAt, Date.now())}`}
          </span>
        </span>
        <ThreadMutedMark rootId={root.id} />
        {fresh ? (
          <span
            aria-hidden="true"
            className={cn(
              "h-2.5 w-2.5 shrink-0 rounded-pill",
              threadMuted(store, root.id) ? "bg-control" : "bg-accent",
            )}
          />
        ) : null}
      </button>
    </li>
  )
}

/** The side pane's Threads: Active or Closed, a search, the last answered first. */
export const ThreadsPanel = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const p = useUi((u) => (u.threadsPanel?.conversationId === conversationId ? u.threadsPanel : null))
  const act = useThreadActions()
  // A Bot chat's Threads are never closed.
  const bot = store.conversations[conversationId]?.conversation.kind === "bot-chat"
  const closed = !bot && (p?.closed ?? false)
  // Every opening (and tab) loads the list again.
  useEffect(() => {
    if (p) void act.loadThreads(conversationId, closed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, p !== null, closed])
  const loaded = store.threadLists[conversationId] !== undefined
  const query = p?.query ?? ""
  const rows = threadsOf(store, conversationId, closed, query)
  const setPanel = (patch: Partial<{ closed: boolean; query: string }>) =>
    setUi((u) => (u.threadsPanel ? { threadsPanel: { ...u.threadsPanel, ...patch } } : {}))
  const start = () => {
    setUi({ startingThread: conversationId })
    closeSide()
    focusComposer(conversationId)
  }
  return (
    <SidePage
      title={t("threads.title")}
      sub={placeName(store, conversationId)}
      end={<IconButton label={t("header.newThread")} icon="plus" onClick={start} />}
      top={
        <>
          {bot ? null : (
            <Segmented
              tabs
              label={t("threads.title")}
              value={closed ? "closed" : "active"}
              options={[
                { value: "active", label: t("threads.active") },
                { value: "closed", label: t("threads.closed") },
              ]}
              onPick={(v) => setPanel({ closed: v === "closed" })}
            />
          )}
          <SearchPill label={t("threads.search")} value={query} onChange={(v) => setPanel({ query: v })} />
        </>
      }
    >
      {!loaded ? (
        <SkeletonRows />
      ) : rows.length > 0 ? (
        <ul aria-label={t("threads.title")} className="m-0 flex list-none flex-col p-0">
          {rows.map((m) => (
            <ThreadRow key={m.id} root={m} />
          ))}
        </ul>
      ) : query.trim() !== "" ? (
        <p role="status" className="m-0 px-4 py-8 text-center text-sub text-muted">
          {t("threads.noMatch", { query: query.trim() })}
        </p>
      ) : closed ? (
        <Empty icon="lock" title={t("threads.noneClosed")} />
      ) : (
        <Empty
          icon="thread"
          title={t("talk.threadsNone")}
          text={t("talk.threadsNoneText")}
          action={
            <Button variant="main" onClick={start}>
              {t("header.newThread")}
            </Button>
          }
        />
      )}
    </SidePage>
  )
}

/** Whether a thread here has unread replies (the dot on the chat's menu). */
export const useFreshThreads = (conversationId: string) => {
  const { store } = useSessionState()
  return threadsOf(store, conversationId, false).some((m) => threadIsUnread(store, m.id) && !threadMuted(store, m.id))
}

/**
 * A thread's right-click / long-press menu: Open, Mark as read, Leave, and Close / Delete for who may. A Bot chat's
 * drawer (`bot`) has Rename in place of Close: its threads are never closed.
 */
export const ThreadContextMenu = ({
  root,
  onOpen,
  bot = false,
  className,
  children,
}: {
  root: ChatMessage
  onOpen: () => void
  bot?: boolean
  className?: string
  children: ReactNode
}) => {
  const { store } = useSessionState()
  const act = useThreadActions()
  const mod = canModerateThread(store, root)
  const items = (
    [
      { value: "open", label: t("ctx.open"), icon: "thread" },
      threadIsUnread(store, root.id) ? { value: "read", label: t("ctx.markRead"), icon: "check" } : null,
      bot ? { value: "rename", label: t("thread.rename"), icon: "edit" } : null,
      muteItem(store, root.id),
      { value: "leave", label: t("threads.unfollow"), icon: "bellOff" },
      mod && !bot ? { value: "close", label: t("threads.close"), icon: "lock", separated: true } : null,
      mod ? { value: "delete", label: t("threads.delete"), icon: "trash", danger: true } : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  return (
    <ContextMenu
      label={t("threads.menu")}
      items={items}
      className={className}
      onPick={(v) =>
        pickMute(v, root.id, act)
          ? undefined
          : v === "open"
            ? onOpen()
            : v === "read"
              ? act.markRead(root.id)
              : v === "rename"
                ? act.startRename(root)
                : v === "leave"
                  ? void act.follow(root.id, false)
                  : v === "close"
                    ? void act.setClosed(root.id, true)
                    : v === "delete"
                      ? act.askDelete(root.id)
                      : undefined
      }
    >
      {children}
    </ContextMenu>
  )
}

/**
 * The thread panel's "…": Join / Leave, Rename for any member; Close / Reopen and Delete for the starter or a Group
 * admin. A Bot chat's threads are never closed, so no Close / Reopen there.
 */
export const ThreadMenuButton = ({ root }: { root: ChatMessage }) => {
  const { store } = useSessionState()
  const act = useThreadActions()
  if (root.threadRootId !== null) return null
  const isThread = root.lastReplyAt !== null
  const mod = isThread && canModerateThread(store, root)
  const closed = root.threadClosedAt !== null
  const closable = mod && store.conversations[root.conversationId]?.conversation.kind !== "bot-chat"
  const following = store.threadSubscribed[root.id] === true
  const items = (
    [
      { value: "all", label: t("threads.all"), icon: "thread" },
      isThread
        ? {
            value: "follow",
            label: following ? t("threads.unfollow") : t("threads.follow"),
            icon: following ? "bellOff" : "bell",
          }
        : null,
      isThread ? muteItem(store, root.id) : null,
      { value: "rename", label: t("thread.rename"), icon: "edit" },
      closable
        ? {
            value: "close",
            label: closed ? t("threads.reopenThread") : t("threads.close"),
            icon: closed ? "thread" : "lock",
          }
        : null,
      mod ? { value: "delete", label: t("threads.delete"), icon: "trash", danger: true, separated: true } : null,
    ] satisfies ReadonlyArray<MenuItem | null>
  ).filter((i) => i !== null)
  return (
    <Menu
      label={t("threads.menu")}
      items={items}
      onPick={(v) =>
        pickMute(v, root.id, act)
          ? undefined
          : v === "all"
            ? openSide({ _tag: "threads" })
            : v === "follow"
              ? void act.follow(root.id, !following)
              : v === "rename"
                ? act.startRename(root)
                : v === "close"
                  ? void act.setClosed(root.id, !closed)
                  : v === "delete"
                    ? act.askDelete(root.id)
                    : undefined
      }
      trigger={<IconButton label={t("threads.menu")} icon="more" className="text-ink" />}
    />
  )
}

/** Under the bar of a closed Thread; Reopen only for who may. */
export const ClosedBanner = ({ root }: { root: ChatMessage | undefined }) => {
  const { store } = useSessionState()
  const act = useThreadActions()
  if (!root || root.threadClosedAt === null) return null
  return (
    <div
      role="status"
      data-thread-banner=""
      className="glass mx-2 flex min-h-13 items-center gap-2 rounded-card ps-4 pe-2 text-sub"
    >
      <Icon name="lock" size={18} className="text-ink-2" />
      <span className="min-w-0 flex-1 py-1">{t("threads.closedBanner")}</span>
      {canModerateThread(store, root) ? (
        <Button className="px-4" onClick={() => void act.setClosed(root.id, false)}>
          {t("threads.reopen")}
        </Button>
      ) : null}
    </div>
  )
}
