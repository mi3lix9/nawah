// A forum Room: its Posts in place of the message stream, and the tags of an open Post. A Post is a titled Thread's
// first message (threads.inConversation lists them), so opening one opens its Thread, and live messages keep the list.
import {
  blockedLine,
  can,
  directory,
  forumPosts,
  isFromBlocked,
  loadThreadList,
  myConversationPermissions,
  postTags,
  roomOfConversation,
  rowTime,
  sameId,
  whoOf,
} from "@nawah/client"
import type { Message as ChatMessage, Room, RoomTag } from "@nawah/contracts"
import type { VirtualListHandle } from "one/ui"
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { openThread } from "../../app/nav.ts"
import { threadName } from "../../app/select.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Button,
  cn,
  Empty,
  Failed,
  Icon,
  KeepLive,
  Menu,
  PageList,
  press,
  Segmented,
  Skeleton,
} from "../../ui/index.ts"
import type { Insets } from "../conversation/Talk.tsx"
import { WhoAvatar } from "../shell/avatars.tsx"
import { markThreadRead } from "../thread/actions.ts"

const PART = 50

/** A tag on a Post. */
const TagLabel = ({ tag }: { tag: RoomTag }) => (
  <span
    dir="auto"
    className="inline-flex min-h-6 max-w-full items-center rounded-pill bg-field px-2.5 text-meta font-medium wrap-anywhere text-ink-2"
  >
    {tag.name}
  </span>
)

/** I may change this Post's tags: it is mine, or I keep this Room's Threads tidy. */
const canTagPost = (store: Parameters<typeof myConversationPermissions>[0], root: ChatMessage) => {
  if (sameId(root.authorId, store.me?.person.id)) return true
  const set = myConversationPermissions(store, root.conversationId)
  return set !== null && can(set, "ManageThreads")
}

const PostRow = ({ post, room }: { post: ChatMessage; room: Room }) => {
  const session = useSession()
  const { store } = useSessionState()
  const who = whoOf(directory(store), post.authorId)
  const fresh = store.threadUnread[post.id] === true
  return (
    <button
      type="button"
      data-post={post.id}
      className={cn("flex w-full gap-3 rounded-bubble bg-bubble px-4 py-3 text-start text-ink shadow-xs", press)}
      onClick={() => {
        if (fresh) markThreadRead(session, post.id)
        openThread(post.id)
      }}
    >
      <WhoAvatar who={who} size={36} />
      <span className="@container flex min-w-0 flex-1 flex-col gap-1">
        <span dir="auto" className={cn("text-name leading-snug wrap-anywhere", fresh ? "font-bold" : "font-medium")}>
          {threadName(post, store) || t("title.thread")}
        </span>
        {post.body ? (
          <span dir="auto" className="line-clamp-2 text-sub leading-snug wrap-anywhere text-ink-2">
            {isFromBlocked(store, post) ? blockedLine() : post.body}
          </span>
        ) : null}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-1 text-meta text-muted">
          {post.threadClosedAt === null ? null : (
            <span className="inline-flex items-center gap-1">
              <Icon name="lock" size={14} />
              {t("gs.closed")}
            </span>
          )}
          {postTags(room, post).map((tag) => (
            <TagLabel key={tag.id} tag={tag} />
          ))}
          <span className="inline-flex items-center gap-1">
            <Icon name="thread" size={16} />
            {t("gs.replies", { count: post.replyCount })}
          </span>
          {/* On a phone always a line of its own: beside the replies it would stand there in one Post and not in the next. */}
          <span className="flex basis-full flex-wrap items-center gap-x-2 gap-y-1.5 @md:basis-auto">
            <span>
              {/* `<bdi>` does nothing on Android. */}
              {`${iso(who.name)} · ${rowTime(post.lastReplyAt ?? post.createdAt, Date.now())}`}
            </span>
            {fresh ? (
              <span className="rounded-pill bg-accent-soft px-2.5 py-0.5 font-semibold text-accent-text">
                {t("gs.new")}
              </span>
            ) : null}
          </span>
        </span>
      </span>
    </button>
  )
}

/** The first Posts, open or closed, and more as the list nears its end; the Posts themselves live in the store. */
const usePosts = (conversationId: string, closed: boolean) => {
  const session = useSession()
  const key = `${conversationId}:${closed}`
  const [state, setState] = useState({ key: "", failed: false, more: false, busy: false })
  const wanted = useRef(key)
  wanted.current = key
  const load = (before: ChatMessage | null) =>
    session
      .call("threads.inConversation", {
        conversationId: conversationId as never,
        closed,
        subscribed: false,
        before: before ? { lastReplyAt: before.lastReplyAt ?? before.createdAt, id: before.id } : null,
        limit: PART,
      })
      .then(
        (rows) => {
          session.update((s) => loadThreadList(s, conversationId, rows))
          // The other list was picked meanwhile: this answer says nothing about it.
          if (wanted.current === key) setState({ key, failed: false, more: rows.length === PART, busy: false })
        },
        () =>
          wanted.current === key &&
          setState((s) => ({ key, failed: true, more: s.key === key && s.more, busy: false })),
      )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load(null), [key])
  const loaded = state.key === key
  return {
    loaded,
    failed: loaded && state.failed,
    /** Older ones are still on the server. */
    more: loaded && state.more && !state.failed,
    /** Another object after every answer. */
    turn: state,
    retry: () => {
      setState({ key: "", failed: false, more: false, busy: false })
      void load(null)
    },
    loadMore: () => {
      if (!loaded || state.busy || !state.more) return
      setState({ ...state, busy: true })
      void load(forumPosts(session.getState().store, conversationId, closed, null).at(-1) ?? null)
    },
  }
}

const ALL = "all"
/** Fewer than this leave a tall window half empty. */
const FEW = 12
const Column = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto w-full max-w-column px-3">{children}</div>
)

export const PostsList = ({ conversationId, insets }: { conversationId: string; insets: Insets }) => {
  const { store } = useSessionState()
  const room = roomOfConversation(store, conversationId)
  const [tagId, setTagId] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)
  const posts = usePosts(conversationId, closed)
  if (!room) return null
  const tag = room.tags.find((x) => x.id === tagId) ?? null
  const rows = forumPosts(store, conversationId, closed, tag?.id ?? null)
  // A tag looks through the Posts that are here: with few of them it reads on, and says there are none only at the end.
  const reads = posts.more && rows.length < FEW
  const { turn, loadMore } = posts
  useEffect(() => {
    if (reads) loadMore()
    // Each answer asks for the next part, also one so fast that nothing was drawn while it was on its way.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reads, turn])
  // The list keeps what is being read where it is when a Post comes above it. At the top that would hide the newest one:
  // two Posts are known here, and the others come while the Room opens.
  const list = useRef<VirtualListHandle>(null)
  const shown = `${closed} ${tag?.id}`
  const read = useRef("")
  const top = rows[0]?.id
  useLayoutEffect(() => {
    if (read.current === shown) return
    let frames = 6
    let frame = requestAnimationFrame(function up() {
      list.current?.scrollTo({ y: 0, animated: false })
      if (--frames > 0) frame = requestAnimationFrame(up)
    })
    return () => cancelAnimationFrame(frame)
  }, [top, shown])
  const canPost = can(myConversationPermissions(store, conversationId) ?? [], "SendMessages")
  const newPost = () =>
    openSheet({ _tag: "NewPost", conversationId, groupId: room.groupId as string, roomId: room.id as string })
  return (
    <div
      data-forum=""
      role="region"
      aria-label={t("forum.list")}
      className="flex min-h-0 flex-1 flex-col"
      style={{ paddingTop: insets.top }}
    >
      <Column>
        <div className="flex flex-wrap items-center gap-2 py-2">
          <Segmented
            label={t("forum.list")}
            className="glass"
            value={closed ? "closed" : "open"}
            options={[
              { value: "open", label: t("gs.openPosts") },
              { value: "closed", label: t("gs.closedPosts") },
            ]}
            onPick={(v) => setClosed(v === "closed")}
          />
          {room.tags.length > 0 ? (
            <Menu
              label={t("gs.tags")}
              items={[
                { value: ALL, label: t("gs.allTags"), checked: tag === null },
                ...room.tags.map((x) => ({ value: x.id as string, label: iso(x.name), checked: x.id === tag?.id })),
              ]}
              onPick={(v) => setTagId(v === ALL ? null : v)}
              trigger={
                <button
                  type="button"
                  aria-label={`${t("gs.tags")}: ${tag?.name ?? t("gs.allTags")}`}
                  className={cn(
                    "inline-flex min-h-hit max-w-full items-center gap-1.5 rounded-pill px-4 text-sub font-medium",
                    tag ? "bg-ink text-bg" : "glass text-ink",
                  )}
                >
                  <Icon name="tag" size={18} />
                  <span dir="auto" className="min-w-0 truncate">
                    {tag?.name ?? t("gs.allTags")}
                  </span>
                  <Icon name="chevronDown" size={16} />
                </button>
              }
            />
          ) : null}
        </div>
      </Column>
      {rows.length > 0 ? (
        <PageList
          key={shown}
          ref={list}
          onScroll={(e) => {
            // Somebody's own scroll: from then on their place is kept, until they are back at the top.
            if (e.userInitiated) read.current = e.offset.y > 8 ? shown : ""
          }}
          items={rows}
          itemKey={(p) => p.id}
          estimatedRowHeight={112}
          overscan={4}
          initialRowCount={8}
          onEndReached={posts.loadMore}
          header={<KeepLive />}
          footer={<div className="h-4" />}
          renderItem={(p) => (
            <Column>
              <div className="pb-2">
                <PostRow post={p} room={room} />
              </div>
            </Column>
          )}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3">
          <KeepLive />
          {posts.failed ? (
            <div className="glass m-auto w-full max-w-95 rounded-card">
              <Failed title={t("gs.postsFailed")} onRetry={posts.retry} />
            </div>
          ) : !posts.loaded || posts.more ? (
            <div
              role="status"
              aria-label={t("gs.postsLoading")}
              className="mx-auto flex w-full max-w-column flex-col gap-2"
            >
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex gap-3 rounded-bubble bg-bubble px-4 py-4">
                  <Skeleton className="h-9 w-9 rounded-pill" />
                  <div className="flex flex-1 flex-col gap-2.5">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3.5 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="glass m-auto w-full max-w-95 rounded-card">
              <Empty
                icon="forum"
                title={t(tag ? "gs.noTagPosts" : closed ? "gs.noClosed" : "gs.noPosts")}
                text={t(tag ? "gs.noTagPostsText" : closed ? "gs.noClosedText" : "gs.noPostsText")}
                {...(tag || closed
                  ? {
                      action: (
                        <Button
                          onClick={() => {
                            setTagId(null)
                            setClosed(false)
                          }}
                        >
                          {t("gs.showAllPosts")}
                        </Button>
                      ),
                    }
                  : {})}
              />
            </div>
          )}
        </div>
      )}
      <Column>
        <footer className="flex justify-center pt-2 pb-3">
          {canPost ? (
            <Button variant="main" wide data-new-post="" className="max-w-95 shadow-(--glass-shadow)" onClick={newPost}>
              <Icon name="plus" size={20} />
              {t("gs.newPost")}
            </Button>
          ) : (
            <p className="glass m-0 flex min-h-hit items-center gap-2 rounded-card px-4 py-2 text-sub text-ink-2">
              <Icon name="lock" size={18} />
              <span className="min-w-0 flex-1 wrap-anywhere">{t("gs.cantPost")}</span>
            </p>
          )}
        </footer>
      </Column>
    </div>
  )
}

/** In an open Post: its tags, and changing them for who may. Nothing outside a forum. */
export const PostTagsBar = ({ root }: { root: ChatMessage | undefined }) => {
  const { store } = useSessionState()
  const room = root ? roomOfConversation(store, root.conversationId) : undefined
  if (!root || room?.kind !== "forum" || root.threadRootId !== null) return null
  const tags = postTags(room, root)
  const edit = canTagPost(store, root) && room.tags.length > 0
  if (tags.length === 0 && !edit) return null
  return (
    // It floats over the replies, under the top bar.
    <div data-post-tags="" className="glass mx-2 flex min-h-12 flex-wrap items-center gap-2 rounded-card ps-4 pe-2">
      {tags.length === 0 ? <span className="text-meta text-muted">{t("gs.noTags")}</span> : null}
      {tags.map((tag) => (
        <TagLabel key={tag.id} tag={tag} />
      ))}
      {edit ? (
        <button
          type="button"
          className="ms-auto flex min-h-hit items-center rounded-control px-2 text-meta font-semibold text-accent-text"
          onClick={() => openSheet({ _tag: "PostTags", rootId: root.id })}
        >
          {t("gs.changeTags")}
        </button>
      ) : null}
    </div>
  )
}
