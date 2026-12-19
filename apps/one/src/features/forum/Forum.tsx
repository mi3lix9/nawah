// A forum room (Room kind "forum"): its Posts list in place of the message stream, the tag chips on a Post, and the
// Post tags bar in an opened Post. A Post is a titled thread root (threads.inConversation lists them), so opening one
// is opening its thread, and live MessageUpserted of roots keep the list in step (live.ts applyThreadRoot).
import {
  can,
  directory,
  forumPosts,
  loadThreadList,
  myConversationPermissions,
  postTags,
  roomOfConversation,
  rowTime,
  sameId,
  whoOf,
} from "@nawah/client"
import type { Message as ChatMessage, Room, RoomTag } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openThread } from "../../app/nav.ts"
import { threadName } from "../../app/select.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, Icon, useToast } from "../../ui/index.ts"
import { WhoAvatar } from "../shell/avatars.tsx"
import { markThreadRead } from "../thread/actions.ts"

/** One page of Posts. */
const POSTS_PAGE = 50

/** A tag on a Post: a small rounded label. */
export const TagChip = ({ tag }: { tag: RoomTag }) => (
  <span
    dir="auto"
    className="inline-flex h-5 shrink-0 items-center rounded-md bg-[var(--surface-2)] px-1.5 text-[11px] font-semibold text-[var(--ink-2)]"
  >
    {tag.name}
  </span>
)

/** A filter or toggle pill: All and each tag above the list, and the tag toggles of a new Post. */
export const TagPill = ({
  on,
  label,
  onClick,
  disabled,
}: {
  on: boolean
  label: string
  onClick: () => void
  disabled?: boolean
}) => (
  <button
    type="button"
    aria-pressed={on}
    disabled={disabled}
    dir="auto"
    className={cn(
      "inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-medium transition disabled:opacity-50",
      on ? "bg-[var(--ink)] text-[var(--bg)]" : "glass text-[var(--ink-2)] hover:text-[var(--ink)]",
    )}
    onClick={onClick}
  >
    {on ? <Icon name="check" size={12} /> : null}
    {label}
  </button>
)

/** Whether I may change this Post's tags: its author, or ManageThreads in its room. */
export const canTagPost = (store: Parameters<typeof myConversationPermissions>[0], root: ChatMessage) => {
  if (sameId(root.authorId, store.me?.person.id)) return true
  const set = myConversationPermissions(store, root.conversationId)
  return set !== null && can(set, "ManageThreads")
}

const PostRow = ({ post, room }: { post: ChatMessage; room: Room }) => {
  const session = useSession()
  const { store } = useSessionState()
  const who = whoOf(directory(store), post.authorId)
  const fresh = store.threadUnread[post.id] === true
  const tags = postTags(room, post)
  const name = threadName(post) || t("title.thread")
  const when = rowTime(post.lastReplyAt ?? post.createdAt, Date.now())
  return (
    <li>
      <button
        type="button"
        data-post={post.id}
        aria-label={[name, fresh ? t("common.unread") : null].filter(Boolean).join(", ")}
        className="glass flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-start transition hover:brightness-[0.98] active:scale-[0.995]"
        onClick={() => {
          if (fresh) markThreadRead(session, post.id)
          openThread(post.id)
        }}
      >
        <WhoAvatar who={who} size={36} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 flex-wrap items-center gap-1">
            <span
              dir="auto"
              className={cn(
                "min-w-0 truncate text-[15px]",
                fresh ? "font-semibold text-[var(--ink)]" : "font-medium text-[var(--ink)]",
              )}
            >
              {post.threadClosedAt !== null ? (
                <Icon name="lock" size={13} className="me-1 inline align-[-1px] text-[var(--muted)]" />
              ) : null}
              {name}
            </span>
            {tags.map((tag) => (
              <TagChip key={tag.id} tag={tag} />
            ))}
          </span>
          <span className="truncate text-xs text-[var(--muted)]">
            <bdi>{who.name}</bdi>
            {` · ${when}`}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 text-xs text-[var(--muted)]">
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Icon name="chat" size={13} />
            {post.replyCount.toLocaleString()}
          </span>
          {fresh ? (
            <span className="rounded-full bg-[var(--accent)] px-1.5 text-[10px] leading-4 font-semibold text-[var(--accent-ink)]">
              {t("forum.new")}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  )
}

/** Loads the first page of open or closed Posts, and more on request; the list itself lives in the store. */
const usePosts = (conversationId: string, closed: boolean) => {
  const session = useSession()
  const toast = useToast()
  const [state, setState] = useState({ key: "", loaded: false, more: false, busy: false })
  const key = `${conversationId}:${closed}`
  const page = (before: ChatMessage | null) =>
    session
      .call("threads.inConversation", {
        conversationId: conversationId as never,
        closed,
        subscribed: false,
        before: before ? { lastReplyAt: before.lastReplyAt ?? before.createdAt, id: before.id } : null,
        limit: POSTS_PAGE,
      })
      .then((rows) => {
        session.update((s) => loadThreadList(s, conversationId, rows))
        setState({ key, loaded: true, more: rows.length === POSTS_PAGE, busy: false })
      })
      .catch((e: Error) => {
        setState((s) => ({ ...s, key, loaded: true, busy: false }))
        toast(e.message)
      })
  useEffect(() => {
    void page(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const current = state.key === key ? state : { key, loaded: false, more: false, busy: false }
  return {
    loaded: current.loaded,
    more: current.more,
    loadMore: () => {
      if (current.busy) return
      setState({ ...current, busy: true })
      const last = forumPosts(session.getState().store, conversationId, closed, null).at(-1) ?? null
      void page(last)
    },
  }
}

/** The forum room's body: New post, Open / Closed, the tag filter, and the Posts, latest activity first. */
export const PostsList = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const room = roomOfConversation(store, conversationId)
  const [tagId, setTagId] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)
  const posts = usePosts(conversationId, closed)
  if (!room) return null
  const shownTag = tagId !== null && room.tags.some((x) => x.id === tagId) ? tagId : null
  const rows = forumPosts(store, conversationId, closed, shownTag)
  const canPost = can(myConversationPermissions(store, conversationId) ?? [], "SendMessages")
  const empty = closed ? t("forum.noneClosed") : shownTag ? t("forum.noneTag") : t("forum.none")
  return (
    <div
      data-forum=""
      className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      aria-label={t("forum.list")}
      role="region"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-3 pt-2 pb-6">
        <div className="flex items-center gap-2">
          <div role="tablist" className="glass flex shrink-0 gap-0.5 rounded-full p-1">
            {([false, true] as const).map((c) => (
              <button
                key={String(c)}
                type="button"
                role="tab"
                aria-selected={closed === c}
                className={cn(
                  "h-7 rounded-full px-3 text-xs font-medium transition",
                  closed === c
                    ? "bg-[var(--bg)] text-[var(--ink)] shadow-xs"
                    : "text-[var(--muted)] hover:text-[var(--ink)]",
                )}
                onClick={() => setClosed(c)}
              >
                {c ? t("forum.closed") : t("forum.open")}
              </button>
            ))}
          </div>
          <span className="min-w-0 flex-1" />
          {canPost ? (
            <button
              type="button"
              data-new-post=""
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] shadow-xs transition hover:opacity-90 active:scale-[0.98]"
              onClick={() =>
                openSheet({
                  _tag: "NewPost",
                  conversationId,
                  groupId: room.groupId as string,
                  roomId: room.id as string,
                })
              }
            >
              <Icon name="plus" size={16} />
              {t("forum.newPost")}
            </button>
          ) : null}
        </div>
        {room.tags.length > 0 ? (
          <div role="group" aria-label={t("forum.filter")} className="-mx-3 flex gap-1.5 overflow-x-auto px-3 py-1">
            <TagPill on={shownTag === null} label={t("forum.all")} onClick={() => setTagId(null)} />
            {room.tags.map((tag) => (
              <TagPill
                key={tag.id}
                on={shownTag === tag.id}
                label={tag.name}
                onClick={() => setTagId(shownTag === tag.id ? null : tag.id)}
              />
            ))}
          </div>
        ) : null}
        {!posts.loaded && rows.length === 0 ? (
          <p role="status" className="p-6 text-center text-sm text-[var(--muted)]">
            {t("common.loading")}
          </p>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm">
            <span className="glass rounded-full px-3 py-1.5 text-[var(--muted)]">{empty}</span>
          </p>
        ) : (
          <ul aria-label={t("forum.list")} className="flex flex-col gap-2">
            {rows.map((post) => (
              <PostRow key={post.id} post={post} room={room} />
            ))}
          </ul>
        )}
        {posts.more ? (
          <button
            type="button"
            className="glass mx-auto mt-1 h-8 rounded-full px-4 text-xs font-medium text-[var(--ink-2)]"
            onClick={posts.loadMore}
          >
            {t("forum.more")}
          </button>
        ) : null}
      </div>
    </div>
  )
}

/** In an opened Post: its tags, and Edit tags for its author or a moderator. Nothing outside a forum. */
export const PostTagsBar = ({ root }: { root: ChatMessage | undefined }) => {
  const { store } = useSessionState()
  const room = root ? roomOfConversation(store, root.conversationId) : undefined
  if (!root || room?.kind !== "forum" || root.threadRootId !== null) return null
  const tags = postTags(room, root)
  const edit = canTagPost(store, root) && room.tags.length > 0
  if (tags.length === 0 && !edit) return null
  return (
    <div data-post-tags="" className="flex flex-wrap items-center gap-1.5 border-b border-[var(--rule)] px-4 py-2">
      <span className="text-[var(--muted)]">
        <Icon name="tag" size={14} />
      </span>
      {tags.length === 0 ? <span className="text-xs text-[var(--muted)]">{t("forum.noTags")}</span> : null}
      {tags.map((tag) => (
        <TagChip key={tag.id} tag={tag} />
      ))}
      {edit ? (
        <button
          type="button"
          className="ms-auto inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
          onClick={() => openSheet({ _tag: "PostTags", rootId: root.id })}
        >
          <Icon name="edit" size={13} />
          {t("forum.editTags")}
        </button>
      ) : null}
    </div>
  )
}
