// A forum (Room kind "forum"): its Posts in place of the messages, and the tags of an opened Post. A Post is a Thread with
// a name, so opening one opens its Thread.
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
import { Button, cn, Empty, Icon, KeepLive, press, Segmented, SkeletonRows, useToast } from "../../ui/index.ts"
import { pressRow, ringInside } from "../../ui/press.ts"
import { type Insets, TalkSpace } from "../conversation/Talk.tsx"
import { WhoAvatar } from "../shell/avatars.tsx"
import { markThreadRead } from "../thread/actions.ts"

/** One page of Posts. */
const POSTS_PAGE = 50

/** A tag on a Post: a small rounded label. */
export const TagChip = ({ tag }: { tag: RoomTag }) => (
  <span
    dir="auto"
    className="inline-flex shrink-0 items-center rounded-pill bg-field px-2 py-px text-tiny font-semibold text-ink-2"
  >
    {tag.name}
  </span>
)

/** On or off: a filter over the Posts, a tag of a new Post. */
export const TagPill = ({
  on,
  label,
  onClick,
  disabled = false,
  sheet = false,
}: {
  on: boolean
  label: string
  onClick: () => void
  disabled?: boolean
  /** On a sheet, not over the wallpaper. */
  sheet?: boolean
}) => (
  <button
    type="button"
    aria-pressed={on}
    disabled={disabled}
    className="group inline-flex min-h-hit shrink-0 items-center text-sub font-medium whitespace-nowrap disabled:opacity-50"
    onClick={onClick}
  >
    <span
      dir="auto"
      className={cn(
        "flex h-9 items-center gap-1.5 rounded-pill px-3",
        on ? "bg-ink text-bg" : cn(sheet ? "bg-field" : "talk-pill", "text-ink"),
      )}
    >
      {on ? <Icon name="check" size={14} /> : null}
      {label}
    </span>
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
        aria-label={[name, t("replies.count", { count: post.replyCount }), fresh ? t("common.unread") : null]
          .filter(Boolean)
          .join(", ")}
        className={cn("flex min-h-row w-full items-center gap-3 px-3 py-2.5 text-start text-ink", pressRow, ringInside)}
        onClick={() => {
          if (fresh) markThreadRead(session, post.id)
          openThread(post.id)
        }}
      >
        <WhoAvatar who={who} size={40} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span dir="auto" className={cn("line-clamp-2 text-body leading-snug wrap-anywhere", fresh && "font-bold")}>
            {post.threadClosedAt !== null ? (
              <Icon name="lock" size={14} className="me-1 inline-block align-middle text-muted" />
            ) : null}
            {name}
          </span>
          {tags.length > 0 ? (
            <span className="flex flex-wrap gap-1">
              {tags.map((tag) => (
                <TagChip key={tag.id} tag={tag} />
              ))}
            </span>
          ) : null}
          <span className="truncate text-meta text-muted">
            <bdi>{who.name}</bdi>
            {` · ${t("replies.count", { count: post.replyCount })} · ${when}`}
          </span>
        </span>
        {fresh ? <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-pill bg-accent" /> : null}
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

/** A forum: New Post, Open or Closed, the tags, and the Posts, the last answered first. */
export const PostsList = ({ conversationId, insets }: { conversationId: string; insets: Insets }) => {
  const { store } = useSessionState()
  const room = roomOfConversation(store, conversationId)
  const [tagId, setTagId] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)
  const posts = usePosts(conversationId, closed)
  if (!room) return null
  const shownTag = tagId !== null && room.tags.some((x) => x.id === tagId) ? tagId : null
  const rows = forumPosts(store, conversationId, closed, shownTag)
  const canPost = can(myConversationPermissions(store, conversationId) ?? [], "SendMessages")
  const write = () =>
    openSheet({ _tag: "NewPost", conversationId, groupId: room.groupId as string, roomId: room.id as string })
  const button = canPost ? (
    <Button variant="main" data-new-post="" onClick={write}>
      <Icon name="plus" size={18} />
      {t("forum.newPost")}
    </Button>
  ) : null
  return (
    <TalkSpace insets={insets} className="gap-2">
      <div data-forum="" className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          tabs
          label={t("forum.list")}
          value={closed ? "closed" : "open"}
          options={[
            { value: "open", label: t("forum.open") },
            { value: "closed", label: t("forum.closed") },
          ]}
          onPick={(v) => setClosed(v === "closed")}
          className="glass min-w-48"
        />
        {button}
      </div>
      {room.tags.length > 0 ? (
        <div role="group" aria-label={t("forum.filter")} className="-mx-3 flex shrink-0 gap-2 overflow-x-auto px-3">
          <KeepLive />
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
        <div className="glass rounded-card">
          <SkeletonRows photo />
        </div>
      ) : rows.length === 0 ? (
        <div className="glass m-auto rounded-sheet">
          <Empty
            icon="forum"
            title={closed ? t("forum.noneClosed") : shownTag ? t("forum.noneTag") : t("forum.none")}
          />
        </div>
      ) : (
        <ul
          aria-label={t("forum.list")}
          className="m-0 flex shrink-0 list-none flex-col divide-y divide-glass-border overflow-hidden rounded-card bg-bubble p-0"
        >
          {rows.map((post) => (
            <PostRow key={post.id} post={post} room={room} />
          ))}
        </ul>
      )}
      {posts.more ? (
        <Button className="glass self-center" onClick={posts.loadMore}>
          {t("forum.more")}
        </Button>
      ) : null}
    </TalkSpace>
  )
}

/** In an opened Post: its tags, and Edit tags for who may. Nothing outside a forum. */
export const PostTagsBar = ({ root }: { root: ChatMessage | undefined }) => {
  const { store } = useSessionState()
  const room = root ? roomOfConversation(store, root.conversationId) : undefined
  if (!root || room?.kind !== "forum" || root.threadRootId !== null) return null
  const tags = postTags(room, root)
  const edit = canTagPost(store, root) && room.tags.length > 0
  if (tags.length === 0 && !edit) return null
  return (
    <div data-post-tags="" className="glass mx-2 flex min-h-12 flex-wrap items-center gap-1.5 rounded-card ps-4 pe-1">
      <Icon name="tag" size={16} className="text-ink-2" />
      {tags.length === 0 ? <span className="text-meta text-ink-2">{t("forum.noTags")}</span> : null}
      {tags.map((tag) => (
        <TagChip key={tag.id} tag={tag} />
      ))}
      {edit ? (
        <button
          type="button"
          className={cn("ms-auto min-h-hit rounded-pill px-3 text-sub font-semibold text-accent-text", press)}
          onClick={() => openSheet({ _tag: "PostTags", rootId: root.id })}
        >
          {t("forum.editTags")}
        </button>
      ) : null}
    </div>
  )
}
