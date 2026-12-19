// Port of apps/web/src/features/thread/threads.ts: the header's Threads list, a thread's right-click / long-press
// menu, the thread panel's "…" with its closed banner, and the Delete thread confirm. Discord-style.
import { rowTime, type Store, threadIsUnread } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import { type ReactNode, useEffect } from "react"
import { openThread } from "../../app/nav.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import {
  Button,
  cn,
  ContextMenu,
  type ContextMenuItem,
  Icon,
  IconButton,
  Menu,
  type MenuItem,
  Popover,
  SearchField,
} from "../../ui/index.ts"
import { useEscape } from "../auth/story.ts"
import { focusComposer } from "../conversation/composer/send.ts"
import { useMembersFit } from "../conversation/MembersPanel.tsx"
import { canModerateThread, threadsOf, useThreadActions } from "./actions.ts"

const ThreadRow = ({ root }: { root: ChatMessage }) => {
  const { store } = useSessionState()
  const current = useUi((u) => u.threadRootId === root.id)
  const act = useThreadActions()
  const fresh = threadIsUnread(store, root.id)
  const when = root.lastReplyAt ?? root.createdAt
  return (
    <li>
      <button
        type="button"
        aria-current={current ? "true" : undefined}
        aria-label={[act.name(root), fresh ? t("common.unread") : null].filter(Boolean).join(", ")}
        className={cn(
          "relative flex w-full items-start gap-3 rounded-md px-2 py-2 text-start hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]",
          current && "bg-[var(--selected)]",
        )}
        onClick={() => {
          setUi({ threadsPanel: null })
          if (fresh) act.markRead(root.id)
          openThread(root.id)
        }}
      >
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--muted)]">
          <Icon name={root.threadClosedAt === null ? "thread" : "lock"} size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span
            dir="auto"
            className={cn(
              "block truncate text-sm",
              fresh ? "font-semibold text-[var(--ink)]" : "font-medium text-[var(--ink-2)]",
            )}
          >
            {act.name(root)}
          </span>
          <span className="block truncate text-xs text-[var(--muted)]">
            {`${t("replies.count", { count: root.replyCount })} · ${rowTime(when, Date.now())}`}
          </span>
        </span>
        {fresh ? <span aria-hidden="true" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" /> : null}
      </button>
    </li>
  )
}

const Tab = ({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) => (
  <button
    type="button"
    role="tab"
    aria-selected={on}
    className={cn(
      "h-7 flex-1 rounded-md text-xs font-medium transition",
      on ? "bg-[var(--bg)] text-[var(--ink)] shadow-xs" : "text-[var(--muted)] hover:text-[var(--ink)]",
    )}
    onClick={onClick}
  >
    {label}
  </button>
)

/** The Threads list: Active / Closed, a search, newest reply first. In the Threads side sheet, or a native sheet. */
export const ThreadsList = ({ conversationId, roomName }: { conversationId: string; roomName: string | null }) => {
  const { store } = useSessionState()
  const p = useUi((u) => (u.threadsPanel?.conversationId === conversationId ? u.threadsPanel : null))
  const act = useThreadActions()
  // A Bot chat's threads are never closed: no Active / Closed tabs there, just every thread.
  const bot = store.conversations[conversationId]?.conversation.kind === "bot-chat"
  const closed = !bot && (p?.closed ?? false)
  // Every opening (and tab) refetches the list.
  useEffect(() => {
    if (p) void act.loadThreads(conversationId, closed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, p !== null, closed])
  const loaded = store.threadLists[conversationId] !== undefined
  const query = p?.query ?? ""
  const rows = threadsOf(store, conversationId, closed, query)
  const empty =
    query.trim() !== ""
      ? t("threads.noMatch", { query: query.trim() })
      : closed
        ? t("threads.noneClosed")
        : t("threads.none")
  const title = threadsTitle(roomName)
  const setPanel = (patch: Partial<{ closed: boolean; query: string }>) =>
    setUi((u) => (u.threadsPanel ? { threadsPanel: { ...u.threadsPanel, ...patch } } : {}))
  return (
    <>
      <header className="flex h-[65px] shrink-0 items-center gap-2 border-b border-[var(--rule)] ps-4 pe-2">
        <span className="text-[var(--muted)]">
          <Icon name="thread" size={18} />
        </span>
        <h2 dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold">
          {title}
        </h2>
        <button
          type="button"
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
          onClick={() => {
            setUi({ startingThread: conversationId, threadsPanel: null, threadRootId: null })
            focusComposer(conversationId)
          }}
        >
          <Icon name="plus" size={14} />
          {t("header.newThread")}
        </button>
        <IconButton label={t("common.close")} icon="close" size={18} onClick={closeThreads} />
      </header>
      <div className="flex flex-col gap-2 px-3 pt-3 pb-2">
        {bot ? null : (
          <div role="tablist" className="flex gap-1 rounded-lg bg-[var(--surface-2)] p-1">
            <Tab on={!closed} label={t("threads.active")} onClick={() => setPanel({ closed: false })} />
            <Tab on={closed} label={t("threads.closed")} onClick={() => setPanel({ closed: true })} />
          </div>
        )}
        <SearchField label={t("threads.search")} value={query} onChange={(v) => setPanel({ query: v })} />
      </div>
      {/* flex-auto, not flex-1: in an auto-height popup a 0 basis is 0 tall on native. */}
      <div className="min-h-0 flex-auto overflow-y-auto px-2 pb-4">
        {!loaded ? (
          <p role="status" className="p-4 text-sm text-[var(--muted)]">
            {t("common.loading")}
          </p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-[var(--muted)]">{empty}</p>
        ) : (
          <ul aria-label={t("threads.title")}>
            {rows.map((m) => (
              <ThreadRow key={m.id} root={m} />
            ))}
          </ul>
        )}
      </div>
    </>
  )
}

const threadsTitle = (roomName: string | null) => (roomName ? t("threads.in", { room: roomName }) : t("threads.title"))

const closeThreads = () => setUi({ threadsPanel: null })

/** Opens (or closes) a conversation's Threads list. One side sheet at a time: on the web it takes the place of the
 *  open thread and the members. */
export const toggleThreads = (conversationId: string) =>
  setUi((u) =>
    u.threadsPanel?.conversationId === conversationId
      ? { threadsPanel: null }
      : {
          threadsPanel: { conversationId, closed: false, query: "" },
          pinsPanel: null,
          membersPeek: false,
          memberCard: null,
          ...(process.env.ONE_PLATFORM === "web" ? { threadRootId: null, threadRename: null } : {}),
        },
  )

/** Whether a thread here has unread replies (the Threads button's dot). */
export const useFreshThreads = (conversationId: string) => {
  const { store } = useSessionState()
  return threadsOf(store, conversationId, false).some((m) => threadIsUnread(store, m.id))
}

/** The header's Threads button (a dot while a thread here has unread replies); it opens the Threads side sheet.
 *  First in the header's icon row. */
export const ThreadsControl = ({ conversationId }: { conversationId: string }) => {
  const open = useUi((u) => u.threadsPanel?.conversationId === conversationId)
  const fresh = useFreshThreads(conversationId)
  return (
    <span className="relative inline-flex">
      <IconButton
        label={t("threads.title")}
        icon="thread"
        aria-pressed={open}
        className={cn(open && "bg-[var(--hover)] text-[var(--ink)]")}
        onClick={() => toggleThreads(conversationId)}
      />
      {fresh ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--accent)] ring-2 ring-[var(--bg)]"
        />
      ) : null}
    </span>
  )
}

export const THREADS_WIDTH = 340

/** The room's name for the Threads title (null outside a Room). */
const roomNameOf = (store: Store, conversationId: string) => {
  const c = store.conversations[conversationId]?.conversation
  if (c?.kind !== "room" || !c.groupId) return null
  return store.groups[c.groupId]?.rooms.find((r) => r.room.conversationId === conversationId)?.room.name ?? null
}

/** The Threads side sheet (web): docked beside the messages like the Members panel when it fits, over the page
 *  otherwise. Only one side sheet shows at a time. */
export const ThreadsPanel = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const open = useUi((u) => u.threadsPanel?.conversationId === conversationId && u.threadRootId === null)
  const fit = useMembersFit(THREADS_WIDTH)
  useEscape(open ? closeThreads : noop)
  if (!open) return null
  const roomName = roomNameOf(store, conversationId)
  const over = !fit
  return (
    <>
      {over ? <div data-threads-scrim="" className="fixed inset-0 z-30 bg-black/30" onClick={closeThreads} /> : null}
      <aside
        aria-label={threadsTitle(roomName)}
        data-threads-panel={over ? "over" : "docked"}
        className={cn(
          "flex min-h-0 shrink-0 flex-col border-s border-[var(--rule)] bg-[var(--surface)]",
          over ? "enter-end fixed inset-y-0 end-0 z-40 w-[min(360px,88vw)] shadow-[var(--shadow)]" : "relative z-30",
        )}
        style={over ? {} : { width: THREADS_WIDTH }}
      >
        <ThreadsList conversationId={conversationId} roomName={roomName} />
      </aside>
    </>
  )
}

const noop = () => {}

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
      { value: "leave", label: t("threads.unfollow"), icon: "bell" },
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
        v === "open"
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
      isThread
        ? { value: "follow", label: following ? t("threads.unfollow") : t("threads.follow"), icon: "bell" }
        : null,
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
        v === "follow"
          ? void act.follow(root.id, !following)
          : v === "rename"
            ? act.startRename(root)
            : v === "close"
              ? void act.setClosed(root.id, !closed)
              : v === "delete"
                ? act.askDelete(root.id)
                : undefined
      }
      trigger={<IconButton label={t("threads.menu")} icon="more" aria-haspopup="menu" />}
    />
  )
}

/** Above the replies of a closed thread; Reopen shows only to who may. The slot is always there, so closing a thread
 *  doesn't shift (and remount) the composer below. */
export const ClosedBanner = ({ root }: { root: ChatMessage | undefined }) => {
  const { store } = useSessionState()
  const act = useThreadActions()
  if (!root || root.threadClosedAt === null) return <div data-thread-banner="" />
  return (
    <div
      data-thread-banner=""
      role="status"
      className="flex items-center gap-2 border-b border-[var(--rule)] bg-[var(--surface-2)] px-4 py-2 text-sm text-[var(--ink-2)]"
    >
      <span className="text-[var(--muted)]">
        <Icon name="lock" size={16} />
      </span>
      <span className="min-w-0 flex-1">{t("threads.closedBanner")}</span>
      {canModerateThread(store, root) ? (
        <Button variant="secondary" className="h-7 px-3 text-xs" onClick={() => void act.setClosed(root.id, false)}>
          {t("threads.reopen")}
        </Button>
      ) : null}
    </div>
  )
}

/** Sheet `DeleteThread`'s body (title: `threads.delete`). */
export const DeleteThreadConfirm = ({ rootId }: { rootId: string }) => {
  const act = useThreadActions()
  return (
    <div className="flex flex-col gap-4 p-5">
      <p className="text-sm text-[var(--ink-2)]">{t("threads.deleteBody")}</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setUi({ sheet: null })}>
          {t("common.cancel")}
        </Button>
        <Button variant="danger" onClick={() => act.confirmDelete(rootId)}>
          <Icon name="trash" size={16} />
          {t("threads.delete")}
        </Button>
      </div>
    </div>
  )
}
