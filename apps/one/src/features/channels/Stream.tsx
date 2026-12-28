// The stream of one feed: a card for each run of a Channel's posts, opened where I left off, with what is new over it.
import {
  channelById,
  feedKey,
  feedMark,
  feedRuns,
  markChannelRead,
  postUnread,
  SAVED_FEED,
  seenUpTo,
  splitFeed,
} from "@nawah/client"
import { type Channel, FEED_POSTS_PER_CHANNEL, type Message, type SavedCursor } from "@nawah/contracts"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { channelHref, navigate } from "../../app/nav.ts"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Empty, Failed, Icon, press } from "../../ui/index.ts"
import { word } from "../../ui/words.ts"
import { pressRow, ringInside } from "../../ui/press.ts"
import { ChannelAvatar } from "../shell/avatars.tsx"
import { loadFeed, loadSaved } from "./data.ts"
import type { FeedItem } from "./feeds.ts"
import { Post } from "./PostCard.tsx"
import { PostList, type PostListHandle, type PostRow } from "./PostList.tsx"
import { useSlice } from "./slice.ts"
import { Stand } from "./Stand.tsx"
import { Unread } from "./Unread.tsx"
import { Waiting } from "./Waiting.tsx"

const NONE: ReadonlyArray<Message> = []
const PAGE = 40
/** Room over where I left off: the end of the last new post shows there is more, clear of the pill. */
const OVER = 60

interface Place {
  readonly top: number
  /** Over the wallpaper: what isn't a post stands on glass. */
  readonly card: boolean
}

export const OpenFeed = ({ feed, ...place }: { feed: FeedItem } & Place) => {
  const session = useSession()
  const { store, chats } = useSessionState()
  // My read marks come with my Channels: without them everything would look new.
  if (store.me === null)
    return chats === "failed" ? (
      <Stand card={place.card} top={place.top}>
        <Failed title={t("feed.failed")} onRetry={session.reload} />
      </Stand>
    ) : (
      <Waiting top={place.top} />
    )
  return feed.id === SAVED_FEED ? <Saved {...place} /> : <Stream key={feed.id ?? "all"} folderId={feed.id} {...place} />
}

/** One row of a card: they join, so a run of a thousand posts is still drawn a few at a time. */
const Part = ({ first, last, children }: { first: boolean; last: boolean; children: ReactNode }) => (
  <div className={cn("mx-auto w-full max-w-170 px-3", first && "pt-3")}>
    <div
      className={cn("overflow-hidden bg-bubble text-bubble-ink", first && "rounded-t-card", last && "rounded-b-card")}
    >
      {children}
    </div>
  </div>
)

const From = ({ channel, posts }: { channel: Channel; posts: ReadonlyArray<Message> }) => {
  const fresh = useSlice((s) => posts.some((m) => postUnread(s, m)))
  return (
    <button
      type="button"
      className={cn(
        "flex min-h-13 w-full items-center gap-2.5 rounded-t-card px-4 pt-2 text-start",
        pressRow,
        ringInside,
      )}
      onClick={() => void navigate(channelHref(channel.id, "feed"))}
    >
      <ChannelAvatar channel={channel} size={36} />
      <span dir="auto" className="min-w-0 truncate text-name font-semibold">
        {channel.name}
      </span>
      {fresh ? <Unread /> : null}
      <Icon name="chevronRight" size={18} className="ms-auto text-muted rtl:-scale-x-100" />
    </button>
  )
}

const line = "border-t border-[color-mix(in_srgb,var(--ink)_9%,transparent)]"

/** The Channels of these posts; the same map until one of them changes (its unread count doesn't count). */
const useChannels = (posts: ReadonlyArray<Message>): ReadonlyMap<string, Channel> => {
  const { store } = useSessionState()
  const last = useRef<ReadonlyMap<string, Channel>>(new Map())
  const now = new Map<string, Channel>()
  for (const id of new Set(posts.map((m) => m.channelId as string))) {
    const channel = channelById(store, id)
    if (channel) now.set(id, channel)
  }
  if (now.size !== last.current.size || [...now].some(([id, c]) => last.current.get(id) !== c)) last.current = now
  return last.current
}

/** The rows of these posts: for each run its Channel, its newest posts, and "2 more from …" for the rest. */
const useRows = (posts: ReadonlyArray<Message>): ReadonlyArray<PostRow> => {
  const channels = useChannels(posts)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const unfold = useCallback((ids: ReadonlyArray<string>) => setUnfolded((was) => new Set([...was, ...ids])), [])
  return useMemo(
    () =>
      feedRuns(posts).flatMap((run): ReadonlyArray<PostRow> => {
        const channel = channels.get(run[0]!.channelId!)
        if (!channel) return []
        const ids = run.map((m) => m.id as string)
        const open = ids.some((id) => unfolded.has(id))
        const shown = open ? run : run.slice(0, FEED_POSTS_PER_CHANNEL)
        const rest = ids.slice(shown.length)
        return [
          {
            // The run's oldest post: new ones join it at the top.
            key: `from-${ids.at(-1)!}`,
            posts: [],
            node: (
              <Part first last={false}>
                <From channel={channel} posts={run} />
              </Part>
            ),
          },
          ...shown.map((m, i) => ({
            key: m.id as string,
            posts: [m.id as string],
            node: (
              <Part first={false} last={rest.length === 0 && i === shown.length - 1}>
                <div className={i > 0 ? line : undefined}>
                  <Post m={m} channel={channel} />
                </div>
              </Part>
            ),
          })),
          ...(rest.length === 0
            ? []
            : [
                {
                  key: `more-${ids.at(-1)!}`,
                  // Folded posts I passed count as seen with the rest of the card.
                  posts: rest,
                  node: (
                    <Part first={false} last>
                      <button
                        type="button"
                        data-more=""
                        className={cn(
                          "flex min-h-12 w-full items-center justify-center gap-1.5 rounded-b-card px-4 text-center text-sub font-semibold text-accent-text",
                          line,
                          pressRow,
                          ringInside,
                        )}
                        onClick={() => unfold(ids)}
                      >
                        <Icon name="chevronDown" size={20} />
                        <span className="min-w-0 wrap-anywhere">
                          {t("feed.more", { count: rest.length, name: channel.name })}
                        </span>
                      </button>
                    </Part>
                  ),
                },
              ]),
        ]
      }),
    [posts, channels, unfolded, unfold],
  )
}

/** Words across the stream: where I left off. */
const LeftOff = ({ card }: { card: boolean }) => (
  <div className="mx-auto flex w-full max-w-170 items-center gap-3 px-3 pt-4 pb-1 text-meta font-semibold text-ink-2">
    <span className="h-px flex-1 bg-rule-strong" />
    <span className={card ? "glass rounded-pill px-3 py-1" : undefined}>{t("feed.leftOff")}</span>
    <span className="h-px flex-1 bg-rule-strong" />
  </div>
)

const End = ({ card, children }: { card: boolean; children: ReactNode }) => (
  <div className="flex justify-center p-4 text-center text-meta text-ink-2">
    <span role="status" className={card ? "glass rounded-pill px-3 py-1" : undefined}>
      {children}
    </span>
  </div>
)

type Loading = "first" | "more" | "failed" | "moreFailed" | "idle"

const Stream = ({ folderId, top, card }: { folderId: string | null } & Place) => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const offline = connection === "offline"
  const source = { folderId, channelId: null }
  const key = feedKey(source)
  const posts = store.feed[key] ?? NONE
  // Where I stood as this feed opened: set once, so what I read now keeps its place.
  const [read] = useState(() => feedMark(store, NONE).read)
  const [mark, setMark] = useState(() => (posts.length > 0 ? feedMark(store, posts) : null))
  const [state, setState] = useState<Loading>("first")
  const [more, setMore] = useState(false)
  const [away, setAway] = useState(false)
  const list = useRef<PostListHandle>(null)

  const load = (next: boolean) => {
    setState(next ? "more" : "first")
    loadFeed(session, source, next, PAGE).then(
      (n) => {
        const all = session.getState().store.feed[key] ?? NONE
        setMark((m) => m ?? { read, since: all.at(-1)?.createdAt ?? 0 })
        setMore(n >= PAGE)
        setState("idle")
      },
      () => setState(next ? "moreFailed" : "failed"),
    )
  }
  useEffect(() => {
    if (!offline) load(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, key, offline])

  // The open tab, or the open feed, pressed again.
  const tap = useUi((u) => u.feedTap)
  const tapped = useRef(tap)
  useEffect(() => {
    if (tapped.current === tap) return
    tapped.current = tap
    if (away) list.current?.toTop()
    else list.current?.toStart()
  }, [tap, away])

  const seen = useRef(new Set<string>())
  const onSeen = (ids: ReadonlyArray<string>) => {
    for (const id of ids) seen.current.add(id)
    const now = session.getState().store
    const all = now.feed[key] ?? NONE
    const just = new Set(ids)
    for (const channelId of new Set(all.filter((m) => just.has(m.id)).map((m) => m.channelId!))) {
      const seq = seenUpTo(now, all, channelId, seen.current)
      const channel = channelById(now, channelId)
      if (seq === null || !channel) continue
      session.update((s) => markChannelRead(s, channel.conversationId, seq))
      session.call("conversations.markRead", { conversationId: channel.conversationId, seq }).catch(() => {})
    }
  }

  const { fresh, older } = useMemo(() => (mark ? splitFeed(posts, mark) : { fresh: NONE, older: NONE }), [posts, mark])
  const freshRows = useRows(fresh)
  const olderRows = useRows(older)
  const split = fresh.length > 0 && older.length > 0
  const rows = useMemo(
    () => [
      ...freshRows,
      ...(split ? [{ key: "left-off", posts: [], node: <LeftOff card={card} /> }] : []),
      ...olderRows,
    ],
    [freshRows, olderRows, split, card],
  )
  // The posts are in the store a moment before I know where I stood in them.
  if (posts.length > 0 && mark === null) return <Waiting top={top} />
  if (posts.length === 0) {
    if (state === "first" && !offline) return <Waiting top={top} />
    if (state === "failed" || offline)
      return (
        <Stand card={card} top={top}>
          <Failed title={t("feed.failed")} onRetry={() => load(false)} />
        </Stand>
      )
    return (
      <Stand card={card} top={top}>
        <Empty
          icon="megaphone"
          title={t("feed.first")}
          text={t("feed.firstText")}
          action={
            <>
              <Button variant="main" onClick={() => openSheet({ _tag: "FindChannel" })}>
                {t("channel.find")}
              </Button>
              <Button onClick={() => openSheet({ _tag: "NewChannel" })}>{t("channel.new")}</Button>
            </>
          }
        />
      </Stand>
    )
  }
  const unread = fresh.filter((m) => postUnread(store, m)).length
  return (
    <div data-feed={folderId ?? "all"} className="relative flex min-h-0 flex-1 flex-col">
      <PostList
        id={key}
        label={t("feed.stream")}
        rows={rows}
        start={split ? "left-off" : null}
        top={top}
        inset={top + OVER}
        bottom={0}
        handle={list}
        {...(store.feedPrefs.markReadOnScroll ? { onSeen } : {})}
        onAway={setAway}
        onEnd={() => more && state === "idle" && !offline && load(true)}
        footer={
          state === "moreFailed" ? (
            <div className="flex flex-col items-center gap-2 p-4 text-center text-meta text-ink-2">
              <span role="alert">{t("feed.olderFailed")}</span>
              <Button onClick={() => load(true)}>{word("tryAgain")}</Button>
            </div>
          ) : (
            <End card={card}>
              {t(offline ? "feed.olderLater" : more || state === "more" ? "feed.loading" : "feed.readAll")}
            </End>
          )
        }
      />
      {away && unread > 0 ? (
        <div className="pointer-events-none absolute inset-x-0 z-10 flex justify-center" style={{ top: top + 8 }}>
          <button
            type="button"
            data-new-posts=""
            className={cn(
              "pointer-events-auto flex min-h-hit items-center gap-1.5 rounded-pill bg-accent px-4 text-sub font-semibold text-accent-ink shadow-(--shadow)",
              press,
            )}
            onClick={() => list.current?.toTop()}
          >
            <Icon name="arrowUp" size={20} />
            {t("feed.newPosts", { count: unread })}
          </button>
        </div>
      ) : null}
    </div>
  )
}

/** The posts I saved, last saved first. */
const Saved = ({ top, card }: Place) => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const offline = connection === "offline"
  const [state, setState] = useState<Loading>("first")
  const [next, setNext] = useState<SavedCursor | null>(null)
  const load = (before: SavedCursor | null) => {
    setState(before ? "more" : "first")
    loadSaved(session, before, PAGE).then(
      (cursor) => {
        setNext(cursor)
        setState("idle")
      },
      () => setState(before ? "moreFailed" : "failed"),
    )
  }
  useEffect(() => {
    if (!offline) load(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, offline])
  const kept = store.feed[SAVED_FEED] ?? NONE
  const { savedPosts } = store
  const posts = useMemo(() => kept.filter((m) => savedPosts?.includes(m.id)), [kept, savedPosts])
  const rows = useRows(posts)
  if (posts.length === 0)
    return state === "first" && !offline ? (
      <Waiting top={top} />
    ) : (
      <Stand card={card} top={top}>
        {state === "failed" || offline ? (
          <Failed title={t("feed.failed")} onRetry={() => load(null)} />
        ) : (
          <Empty
            icon="bookmark"
            title={t("feed.nothingSaved")}
            text={t("feed.savedHow")}
            action={<Button onClick={() => setUi({ feedFolderId: null })}>{t("feed.showAll")}</Button>}
          />
        )}
      </Stand>
    )
  return (
    <div data-feed="saved" className="relative flex min-h-0 flex-1 flex-col">
      <PostList
        id={SAVED_FEED}
        label={t("feed.saved")}
        rows={rows}
        top={top}
        bottom={24}
        onEnd={() => next && state === "idle" && !offline && load(next)}
      />
    </div>
  )
}
