// The Feed tab. Sidebar (FeedList): folder tabs (folders that hold channels), "All posts", then one row per source
// channel. Main pane (FeedPane): the title, Posts | Channels, the filter chips, then the stream of post cards (at most
// two per channel in a row, then "+ N more from X"; "You're caught up" at the read mark) or the channel rows. On a
// phone the list is the tab and the stream opens full screen (`/feed/posts`).
import {
  channelById,
  channelRowById,
  FEED_FILTERS,
  feedFolders,
  feedKey,
  feedSources,
  feedTabShown,
  feedUnread,
  filterFeed,
  type FeedFilter,
  groupFeed,
  markChannelRead,
  postUnread,
} from "@nawah/client"
import { FEED_POSTS_PER_CHANNEL, type Message } from "@nawah/contracts"
import { Link } from "one"
import { useEffect, useRef, useState } from "react"
import { useMobile } from "../../app/mobile.ts"
import { channelHref, feedHref, navigate, useAppRoute } from "../../app/nav.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, Icon, IconButton, useToast } from "../../ui/index.ts"
import { SearchField } from "../../ui/SearchField.tsx"
import { BackPill } from "../conversation/topbar.tsx"
import { SidebarToggle } from "../shell/SidebarToggle.tsx"
import { ChannelListRow } from "./ChannelListRow.tsx"
import { loadFeed, useChannelActions } from "./data.ts"
import { PostCard } from "./PostCard.tsx"
import { useSeen } from "./seen.ts"

export const feedPostsHref = "/feed/posts"

const tabClass = (active: boolean) =>
  cn(
    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]",
    active
      ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
      : "font-medium text-[var(--ink-2)] hover:bg-[var(--hover)] hover:text-[var(--ink)]",
  )

/** All, then each folder that holds channels: the Feed's tabs (shared with Chats' folders). */
const FeedTabs = () => {
  const { store } = useSessionState()
  const picked = useUi((u) => u.feedFolderId)
  const folders = feedFolders(store)
  if (folders.length === 0) return null
  const current = folders.some((f) => f.id === picked) ? picked : null
  return (
    <div
      role="tablist"
      aria-label={t("folders.bar")}
      className="flex shrink-0 items-center gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:none]"
    >
      {[null, ...folders].map((f) => {
        const id = f?.id ?? null
        const n = feedUnread(store, id, Date.now())
        return (
          <button
            key={id ?? "all"}
            type="button"
            role="tab"
            aria-selected={current === id}
            className={tabClass(current === id)}
            onClick={() => setUi({ feedFolderId: id })}
          >
            {f?.emoji ? <span aria-hidden="true">{f.emoji}</span> : null}
            <span dir="auto">{f ? f.name : t("feed.filter.all")}</span>
            {n > 0 ? <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" /> : null}
          </button>
        )
      })}
    </div>
  )
}

/** The open Feed folder (null: All), when it still holds channels. */
export const useFeedFolder = () => {
  const { store } = useSessionState()
  const picked = useUi((u) => u.feedFolderId)
  return feedFolders(store).find((f) => f.id === picked) ?? null
}

export const FeedList = () => {
  const { store } = useSessionState()
  const route = useAppRoute()
  const mobile = useMobile()
  const [query, setQuery] = useState("")
  const folder = useFeedFolder()
  const q = query.trim().toLowerCase()
  const sources = feedSources(store, folder?.id ?? null).filter(
    (r) => q === "" || r.channel.name.toLowerCase().includes(q),
  )
  const unread = feedUnread(store, folder?.id ?? null, Date.now())
  const allActive = route._tag === "Feed" || route._tag === "FeedPosts"
  const allHref = mobile ? feedPostsHref : feedHref
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {mobile ? (
        <header className="flex shrink-0 flex-col gap-3 px-4 pt-2 pb-3">
          <div className="flex h-11 items-center gap-2">
            <h1 className="m-0 min-w-0 flex-1 truncate text-[26px] font-bold text-[var(--accent)]">
              {t("feed.title")}
            </h1>
            <IconButton
              label={t("channel.new")}
              icon="compose"
              size={22}
              className="-me-2 h-11 w-11 rounded-full text-[var(--ink)]"
              onClick={() => setUi({ newOpen: true, newKind: "chat" })}
            />
          </div>
          <SearchField label={t("feed.find")} value={query} onChange={setQuery} className="h-12 gap-3 ps-4 pe-2" />
        </header>
      ) : (
        <header className="list-head flex h-14 shrink-0 items-center gap-2 ps-[18px] pe-3">
          <SidebarToggle />
          <SearchField label={t("feed.find")} value={query} onChange={setQuery} className="min-w-0 flex-1" />
        </header>
      )}
      <FeedTabs />
      <nav aria-label={t("feed.title")} className="min-h-0 flex-1 overflow-y-auto pb-2">
        <ul className="flex flex-col gap-1">
          <li>
            <Link href={allHref as never} asChild>
              <a
                href={allHref}
                aria-current={allActive && !mobile ? "page" : undefined}
                data-all-posts=""
                className="side-row relative mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#f97316] to-[#8b5cf6] text-lg text-white">
                  📰
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    {folder ? folder.name : t("feed.allPosts")}
                  </span>
                  <span className="block truncate text-[13px] text-[var(--muted)]">
                    {unread > 0
                      ? t("feed.newFrom", { count: unread, channels: sources.filter((r) => r.unreadPosts > 0).length })
                      : t("feed.caughtUpShort")}
                  </span>
                </span>
              </a>
            </Link>
          </li>
          {sources.map((row) => (
            <ChannelListRow
              key={row.channel.id}
              row={row}
              from="feed"
              active={route._tag === "Channel" && route.channelId === row.channel.id}
            />
          ))}
        </ul>
        {sources.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-[var(--muted)]">{t("feed.empty")}</p>
        ) : null}
      </nav>
    </div>
  )
}

const Segmented = ({
  value,
  onChange,
}: {
  value: "posts" | "channels"
  onChange: (v: "posts" | "channels") => void
}) => (
  <div role="tablist" aria-label={t("feed.view")} className="glass flex shrink-0 gap-0.5 rounded-full p-1">
    {(["posts", "channels"] as const).map((v) => (
      <button
        key={v}
        type="button"
        role="tab"
        aria-selected={value === v}
        className={cn(
          "h-7 rounded-full px-3 text-xs font-medium transition",
          value === v ? "bg-[var(--bg)] text-[var(--ink)] shadow-xs" : "text-[var(--muted)] hover:text-[var(--ink)]",
        )}
        onClick={() => onChange(v)}
      >
        {t(`feed.view.${v}`)}
      </button>
    ))}
  </div>
)

const CaughtUp = () => (
  <li data-caught-up="" className="flex items-center gap-3 px-2 py-2 text-xs font-medium text-[var(--ok,#16a34a)]">
    <span className="h-px flex-1 bg-current opacity-40" />
    <span className="glass rounded-full px-3 py-1">✓ {t("feed.caughtUp")}</span>
    <span className="h-px flex-1 bg-current opacity-40" />
  </li>
)

/** The stream (`/feed`, `/feed/posts`): a folder's or all of my Feed. */
export const FeedPane = () => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const mobile = useMobile()
  const act = useChannelActions()
  const folder = useFeedFolder()
  const filter = useUi((u) => u.feedFilter)
  const source = { folderId: folder?.id ?? null, channelId: null }
  const key = feedKey(source)
  const [state, setState] = useState({ key: "", more: false, busy: false })
  useEffect(() => {
    setState({ key, more: false, busy: true })
    loadFeed(session, source, false).then(
      (n) => setState({ key, more: n >= 40, busy: false }),
      (e: Error) => (setState({ key, more: false, busy: false }), toast(e.message)),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, key])
  const prefs = store.feedPrefs
  const posts = filterFeed(store, store.feed[key] ?? [], filter)
  const items = groupFeed(posts, (m) => postUnread(store, m), FEED_POSTS_PER_CHANNEL)
  // Seen while scrolling: once every unread post of a channel here has been on screen, it is read up to the newest.
  const seenIds = useRef(new Set<string>())
  const seen = useSeen(prefs.markReadOnScroll, (postId) => {
    seenIds.current.add(postId)
    const st = session.getState().store
    const m = (st.feed[key] ?? []).find((x) => x.id === postId)
    if (!m || !postUnread(st, m)) return
    const unreadHere = (st.feed[key] ?? []).filter((x) => x.channelId === m.channelId && postUnread(st, x))
    if (!unreadHere.every((x) => seenIds.current.has(x.id))) return
    const seq = Math.max(...unreadHere.map((x) => x.seq))
    session.update((s) => markChannelRead(s, m.conversationId, seq))
    session.call("conversations.markRead", { conversationId: m.conversationId, seq }).catch(() => {})
  })
  const title = folder ? folder.name : t("feed.allPosts")
  const sources = feedSources(store, folder?.id ?? null)
  const card = (m: Message) => {
    const channel = channelById(store, m.channelId)
    if (!channel) return null
    return (
      <li key={m.id} data-seen={m.id} ref={seen as never} className="list-none">
        <PostCard m={m} channel={channel} showChannel unread={postUnread(store, m)} />
      </li>
    )
  }
  return (
    <section aria-label={t("feed.title")} data-feed="" className="glass-frame flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="glass-top flex shrink-0 flex-wrap items-center gap-2">
        {mobile ? <BackPill href={feedHref} /> : null}
        <div className="glass-pill flex min-w-0 flex-1 flex-col justify-center px-4 py-1.5">
          <span dir="auto" className="truncate text-[17px] font-semibold">
            {title}
          </span>
          <span className="truncate text-xs text-[var(--muted)]">
            {t("feed.sub", { count: sources.length, per: FEED_POSTS_PER_CHANNEL })}
          </span>
        </div>
        <Segmented value={prefs.view} onChange={(view) => void act.setPrefs({ ...prefs, view })} />
      </header>
      {prefs.view === "posts" ? (
        <div
          role="group"
          aria-label={t("feed.filter")}
          className="flex shrink-0 gap-1.5 overflow-x-auto px-3 py-2 [scrollbar-width:none]"
        >
          {FEED_FILTERS.map((f: FeedFilter) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              className={cn(
                "inline-flex h-8 shrink-0 items-center rounded-full px-3 text-xs font-medium transition",
                filter === f
                  ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                  : "glass text-[var(--ink-2)] hover:text-[var(--ink)]",
              )}
              onClick={() => setUi({ feedFilter: f })}
            >
              {t(`feed.filter.${f}`)}
            </button>
          ))}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[600px] flex-col gap-3 px-3 pt-1 pb-8">
          {prefs.view === "channels" ? (
            <ul aria-label={t("feed.view.channels")} className="glass flex flex-col gap-1 rounded-2xl py-2">
              {sources.map((row) => (
                <ChannelListRow key={row.channel.id} row={row} from="feed" active={false} />
              ))}
            </ul>
          ) : state.busy && posts.length === 0 ? (
            <p role="status" className="p-6 text-center text-sm text-[var(--muted)]">
              {t("common.loading")}
            </p>
          ) : items.length === 0 ? (
            <p className="py-12 text-center text-sm">
              <span className="glass rounded-full px-3 py-1.5 text-[var(--muted)]">
                {filter === "all" ? t("feed.empty") : t("feed.noMatch")}
              </span>
            </p>
          ) : (
            <ul aria-label={t("feed.stream")} className="flex flex-col gap-3">
              {items.map((item) =>
                item._tag === "caughtUp" ? (
                  <CaughtUp key="caught-up" />
                ) : item._tag === "more" ? (
                  <li key={`more-${item.key}`} className="-mt-1 list-none">
                    <button
                      type="button"
                      data-more=""
                      className="glass inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[var(--accent)]"
                      onClick={() => void navigate(channelHref(item.channelId, "feed"))}
                    >
                      <Icon name="plus" size={13} />
                      {t("feed.more", {
                        count: item.count,
                        name: channelRowById(store, item.channelId)?.channel.name ?? "",
                      })}
                    </button>
                  </li>
                ) : (
                  card(item.post)
                ),
              )}
            </ul>
          )}
          {prefs.view === "posts" && state.more && !state.busy ? (
            <button
              type="button"
              className="glass mx-auto h-8 rounded-full px-4 text-xs font-medium text-[var(--ink-2)]"
              onClick={() => {
                setState({ ...state, busy: true })
                loadFeed(session, source, true).then(
                  (n) => setState({ key, more: n >= 40, busy: false }),
                  () => setState({ key, more: false, busy: false }),
                )
              }}
            >
              {t("feed.older")}
            </button>
          ) : null}
        </div>
      </div>
    </section>
  )
}

/** The Feed tab shows (Settings › Feed: auto once I subscribe, shown, hidden). */
export const useFeedTab = () => feedTabShown(useSessionState().store)
