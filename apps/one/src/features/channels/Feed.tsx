// The Feed tab: a stream of posts from my channels. My feeds are All, each folder that holds channels, and Saved: the
// sidebar on desktop (FeedList), tabs over the stream on a phone. The stream (FeedStream) opens where I left off, with
// what's new above and a "3 new posts" pill that goes to it; each run of a channel's posts is one card.
import {
  channelById,
  emptyDraft,
  feedFolders,
  feedKey,
  feedMark,
  feedRuns,
  feedSources,
  feedUnread,
  isSaved,
  markChannelRead,
  postUnread,
  SAVED_FEED,
  seenUpTo,
  splitFeed,
} from "@nawah/client"
import type { Message, SavedCursor } from "@nawah/contracts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useMobile } from "../../app/mobile.ts"
import { feedHref, navigate, settingsHref, useAppRoute } from "../../app/nav.ts"
import { getUi, openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, ContextMenu, Icon, IconButton, type IconName, Menu, useToast } from "../../ui/index.ts"
import { SearchField } from "../../ui/SearchField.tsx"
import { TopBar } from "../conversation/topbar.tsx"
import { tabClass } from "../folders/FolderTabs.tsx"
import { ChannelAvatar } from "../shell/avatars.tsx"
import { SidebarToggle } from "../shell/SidebarToggle.tsx"
import { TabHeader } from "../shell/TabHeader.tsx"
import { ChannelListRow } from "./ChannelListRow.tsx"
import { loadFeed, loadSaved, useChannelActions } from "./data.ts"
import { type FeedRow, FeedScroller } from "./FeedScroller"
import { FeedCard } from "./PostCard.tsx"

const NONE: ReadonlyArray<Message> = []

// ---- my feeds ----------------------------------------------------------------------------------------------

interface FeedItem {
  readonly id: string | null
  readonly name: string
  readonly icon: IconName
  readonly emoji: string | null
  readonly fresh: boolean
}

/** All, each folder that holds channels, then Saved (a server that has it). `open` is the one on screen. */
const useFeeds = () => {
  const { store } = useSessionState()
  const picked = useUi((u) => u.feedFolderId)
  const fresh = (id: string | null) => feedUnread(store, id, Date.now()) > 0
  const all: FeedItem = { id: null, name: t("feed.filter.all"), icon: "megaphone", emoji: null, fresh: fresh(null) }
  const feeds: ReadonlyArray<FeedItem> = [
    all,
    ...feedFolders(store).map((f) => ({
      id: f.id as string,
      name: f.name,
      icon: "folder" as const,
      emoji: f.emoji,
      fresh: fresh(f.id),
    })),
    ...(store.savedPosts === null
      ? []
      : [{ id: SAVED_FEED, name: t("feed.saved"), icon: "bookmark" as const, emoji: null, fresh: false }]),
  ]
  return { feeds, open: feeds.find((f) => f.id === picked) ?? all }
}

/** Opens a feed; the open one again goes to its newest post, or back to where I left off. */
const pickFeed = (id: string | null, again: boolean) =>
  setUi(again ? { feedTap: getUi().feedTap + 1 } : { feedFolderId: id })

const isFolder = (f: FeedItem) => f.id !== null && f.id !== SAVED_FEED

const newFeed = () => openSheet({ _tag: "EditFolder", folderId: null, preset: emptyDraft(), pick: "include" })

/** A folder's feed: right click or a long press edits it. */
const FeedContext = ({ feed, className, children }: { feed: FeedItem; className?: string; children: ReactNode }) => {
  const act = useChannelActions()
  if (!isFolder(feed)) return <div className={className}>{children}</div>
  return (
    <ContextMenu
      label={feed.name}
      {...(className ? { className } : {})}
      items={[
        { value: "edit", label: t("folders.editOne"), icon: "edit" },
        { value: "read", label: t("feed.markAllRead"), icon: "checkCheck" },
      ]}
      onPick={(v) =>
        v === "edit"
          ? openSheet({ _tag: "EditFolder", folderId: feed.id })
          : void act.markFeedRead(feed.id).catch(() => {})
      }
    >
      {children}
    </ContextMenu>
  )
}

/** ⋯: what acts on the open feed, and the channels behind it. */
const FeedMenu = ({ className }: { className?: string }) => {
  const act = useChannelActions()
  const { open } = useFeeds()
  return (
    <Menu
      label={t("feed.menu")}
      items={[
        ...(open.id === SAVED_FEED
          ? []
          : [{ value: "read", label: t("feed.markAllRead"), icon: "checkCheck" as const }]),
        { value: "new", label: t("feed.newFeed"), icon: "folderPlus" },
        { value: "manage", label: t("feed.manage"), icon: "megaphone" },
        { value: "settings", label: t("tabs.settings"), icon: "gear", separated: true },
      ]}
      onPick={(v) => {
        if (v === "read") void act.markFeedRead(open.id).catch(() => {})
        else if (v === "new") newFeed()
        else if (v === "manage") openSheet({ _tag: "ManageChannels" })
        else void navigate(settingsHref("feed"))
      }}
      trigger={
        <button
          type="button"
          aria-label={t("feed.menu")}
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]",
            className,
          )}
        >
          <Icon name="more" size={20} />
        </button>
      }
    />
  )
}

/** Channels whose name matches, in place of the feeds or the stream while I search. */
const Found = ({ query }: { query: string }) => {
  const { store } = useSessionState()
  const route = useAppRoute()
  const q = query.trim().toLowerCase()
  const rows = feedSources(store, null).filter((r) => r.channel.name.toLowerCase().includes(q))
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-2">
      <ul className="flex flex-col gap-1">
        {rows.map((row) => (
          <ChannelListRow
            key={row.channel.id}
            row={row}
            from="feed"
            active={route._tag === "Channel" && route.channelId === row.channel.id}
          />
        ))}
      </ul>
      {rows.length === 0 ? (
        <p className="px-6 py-8 text-center text-sm text-[var(--muted)]">{t("feed.noChannels")}</p>
      ) : null}
    </div>
  )
}

/** The sidebar on desktop: my feeds. On a phone this is the whole tab: the feeds as tabs, then the stream. */
export const FeedList = () => (useMobile() ? <PhoneFeed /> : <Feeds />)

const Feeds = () => {
  const [query, setQuery] = useState("")
  const route = useAppRoute()
  const { feeds, open } = useFeeds()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="list-head flex h-14 shrink-0 items-center gap-2 ps-[18px] pe-3">
        <SidebarToggle />
        <SearchField label={t("feed.find")} value={query} onChange={setQuery} className="min-w-0 flex-1" />
      </header>
      {query.trim() !== "" ? (
        <Found query={query} />
      ) : (
        <nav aria-label={t("feed.mine")} className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-1 pb-2">
          <ul className="flex flex-col gap-0.5">
            {feeds.map((f) => {
              const active = route._tag === "Feed" && open.id === f.id
              return (
                <li key={f.id ?? "all"}>
                  <FeedContext feed={f}>
                    <button
                      type="button"
                      data-feed-item={f.id ?? "all"}
                      aria-current={active ? "page" : undefined}
                      className="side-row mx-2 flex w-[calc(100%-16px)] items-center gap-3 rounded-lg px-2 py-1.5 text-start"
                      onClick={() => {
                        pickFeed(f.id, active)
                        if (route._tag !== "Feed") void navigate(feedHref)
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent-soft)] text-lg text-[var(--accent)]"
                      >
                        {f.emoji ?? <Icon name={f.icon} size={18} />}
                      </span>
                      <span dir="auto" className="row-title min-w-0 flex-1 truncate text-sm font-medium">
                        {f.name}
                      </span>
                      {f.fresh ? (
                        <span
                          aria-label={t("common.unread")}
                          className="me-1 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]"
                        />
                      ) : null}
                    </button>
                  </FeedContext>
                </li>
              )
            })}
          </ul>
          <div className="mx-4 my-2 h-px shrink-0 bg-[var(--rule)]" />
          {(
            [
              ["plus", "feed.newFeed", newFeed],
              ["megaphone", "feed.manage", () => openSheet({ _tag: "ManageChannels" })],
            ] as const
          ).map(([icon, label, run]) => (
            <button
              key={label}
              type="button"
              className="mx-2 flex items-center gap-3 rounded-lg px-2 py-2 text-start text-[13px] text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              onClick={run}
            >
              <span className="flex w-9 justify-center">
                <Icon name={icon} size={16} />
              </span>
              {t(label)}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}

const PhoneFeed = () => {
  const [query, setQuery] = useState<string | null>(null)
  const { feeds, open } = useFeeds()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TabHeader
        title={t("feed.title")}
        menu={
          <>
            <IconButton
              label={t("feed.find")}
              icon={query === null ? "search" : "close"}
              size={22}
              className="h-11 w-11 rounded-full text-[var(--ink)]"
              onClick={() => setQuery(query === null ? "" : null)}
            />
            <FeedMenu className="h-11 w-11 text-[var(--ink)]" />
          </>
        }
        action={
          <IconButton
            label={t("channel.new")}
            icon="compose"
            size={22}
            className="-me-2 h-11 w-11 rounded-full text-[var(--ink)]"
            onClick={() => setUi({ newOpen: true, newKind: "chat" })}
          />
        }
      >
        {query === null ? null : (
          <SearchField
            autoFocus
            label={t("feed.find")}
            value={query}
            onChange={setQuery}
            className="h-12 gap-3 ps-4 pe-2"
          />
        )}
      </TabHeader>
      {query !== null ? (
        <Found query={query} />
      ) : (
        <>
          {feeds.length > 1 ? (
            <div
              role="tablist"
              aria-label={t("feed.mine")}
              className="flex shrink-0 items-center gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:none]"
            >
              {feeds.map((f) => (
                <FeedContext key={f.id ?? "all"} feed={f} className="flex shrink-0">
                  <button
                    type="button"
                    role="tab"
                    data-feed-item={f.id ?? "all"}
                    aria-selected={open.id === f.id}
                    className={tabClass(open.id === f.id)}
                    onClick={() => pickFeed(f.id, open.id === f.id)}
                  >
                    {f.emoji ? <span aria-hidden="true">{f.emoji}</span> : null}
                    <span dir="auto">{f.name}</span>
                    {f.fresh ? (
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                    ) : null}
                  </button>
                </FeedContext>
              ))}
            </div>
          ) : null}
          <OpenFeed />
        </>
      )}
    </div>
  )
}

// ---- the stream --------------------------------------------------------------------------------------------

/** The main pane on desktop web. A phone shows the stream in the tab itself (FeedList), so nothing here. */
export const FeedPane = () => {
  const { store } = useSessionState()
  const { open } = useFeeds()
  if (useMobile()) return null
  const saved = open.id === SAVED_FEED
  return (
    <section aria-label={t("feed.title")} className="glass-frame flex min-h-0 min-w-0 flex-1 flex-col">
      <TopBar
        back={null}
        title={
          <div className="min-w-0 flex-1 ps-4">
            <span dir="auto" className="block truncate text-[17px] leading-6 font-semibold">
              {open.id === null ? t("feed.title") : open.name}
            </span>
            <span className="block truncate text-[12.5px] leading-4 text-[var(--muted)]">
              {saved ? t("feed.savedAbout") : t("feed.channels", { count: feedSources(store, open.id).length })}
            </span>
          </div>
        }
        actions={<FeedMenu />}
      />
      <OpenFeed />
    </section>
  )
}

const OpenFeed = () => {
  const { store } = useSessionState()
  const { open } = useFeeds()
  // My read marks come with the bootstrap: without them everything would look new.
  if (store.me === null) return <Note>{t("common.loading")}</Note>
  return open.id === SAVED_FEED ? <SavedStream /> : <FeedStream key={open.id ?? "all"} folderId={open.id} />
}

/** Room over the first row, and over where I left off: under the desktop's floating bar, and clear of the pill. */
const useRoom = () => (useMobile() ? { top: 8, inset: 56 } : { top: 80, inset: 124 })

const Note = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-8 text-center text-sm text-[var(--muted)]">
    {children}
  </div>
)

/** A thin rule with words: where I left off, or nothing new. */
const Mark = ({ icon, children }: { icon?: IconName; children: ReactNode }) => (
  <div className="flex items-center gap-3 px-2 py-0.5 text-xs font-medium text-[var(--muted)]">
    <span className="h-px flex-1 bg-[var(--rule-strong)]" />
    <span className="flex items-center gap-1.5">
      {icon ? <Icon name={icon} size={13} /> : null}
      {children}
    </span>
    <span className="h-px flex-1 bg-[var(--rule-strong)]" />
  </div>
)

/** A card per run of one channel's posts; `+ N more` unfolds a run where it is. */
const useCards = () => {
  const { store } = useSessionState()
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  return (posts: ReadonlyArray<Message>): ReadonlyArray<FeedRow> =>
    feedRuns(posts).flatMap((run) => {
      const channel = channelById(store, run[0]!.channelId)
      if (!channel) return []
      const ids = run.map((m) => m.id as string)
      return {
        // The run's oldest post: new ones join it at the top.
        key: ids.at(-1)!,
        posts: ids,
        node: (
          <FeedCard
            channel={channel}
            posts={run}
            open={ids.some((id) => unfolded.has(id))}
            onOpen={() => setUnfolded(new Set([...unfolded, ...ids]))}
          />
        ),
      }
    })
}

const FeedStream = ({ folderId }: { folderId: string | null }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const cards = useCards()
  const room = useRoom()
  const source = { folderId, channelId: null }
  const key = feedKey(source)
  const posts = store.feed[key] ?? NONE
  // Where I stood as this feed opened: set once, so what I read now keeps its place.
  const [read] = useState(() => feedMark(store, NONE).read)
  const [mark, setMark] = useState(() => (posts.length > 0 ? feedMark(store, posts) : null))
  const [page, setPage] = useState({ busy: true, more: false })
  const [away, setAway] = useState(false)
  const scroller = useRef<{ toTop: () => void; toStart: () => void }>(null)
  const load = (more: boolean) => {
    setPage({ busy: true, more })
    loadFeed(session, source, more).then(
      (n) => {
        const list = session.getState().store.feed[key] ?? NONE
        setMark((m) => m ?? { read, since: list.at(-1)?.createdAt ?? 0 })
        setPage({ busy: false, more: n >= 40 })
      },
      (e: Error) => {
        setPage({ busy: false, more: false })
        toast(e.message)
      },
    )
  }
  useEffect(() => {
    load(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, key])

  const tap = useUi((u) => u.feedTap)
  const tapped = useRef(tap)
  useEffect(() => {
    if (tapped.current === tap) return
    tapped.current = tap
    if (away) scroller.current?.toTop()
    else scroller.current?.toStart()
  }, [tap, away])

  const seen = useRef(new Set<string>())
  const onSeen = (ids: ReadonlyArray<string>) => {
    if (!store.feedPrefs.markReadOnScroll) return
    for (const id of ids) seen.current.add(id)
    const now = session.getState().store
    const list = now.feed[key] ?? NONE
    for (const channelId of new Set(list.filter((m) => ids.includes(m.id)).map((m) => m.channelId!))) {
      const seq = seenUpTo(now, list, channelId, seen.current)
      const channel = channelById(now, channelId)
      if (seq === null || !channel) continue
      session.update((s) => markChannelRead(s, channel.conversationId, seq))
      session.call("conversations.markRead", { conversationId: channel.conversationId, seq }).catch(() => {})
    }
  }

  if (mark === null && page.busy) return <Note>{t("common.loading")}</Note>
  if (mark === null || posts.length === 0)
    return (
      <Note>
        <p className="max-w-72">{t("feed.empty")}</p>
        <Button onClick={() => openSheet({ _tag: "FindChannel" })}>{t("channel.find")}</Button>
      </Note>
    )
  const { fresh, older } = splitFeed(posts, mark)
  const unread = fresh.filter((m) => postUnread(store, m))
  const start = fresh.length > 0 && older.length > 0 ? "left-off" : null
  const rows: ReadonlyArray<FeedRow> = [
    ...cards(fresh),
    ...(start
      ? [{ key: start, posts: [], node: <Mark>{t("feed.leftOff")}</Mark> }]
      : fresh.length === 0
        ? [{ key: "caught-up", posts: [], node: <Mark icon="check">{t("feed.caughtUpShort")}</Mark> }]
        : []),
    ...cards(older),
  ]
  const pill = away && unread.length > 0
  const faces = [...new Set(unread.map((m) => m.channelId!))].slice(0, 3).flatMap((id) => channelById(store, id) ?? [])
  return (
    <div data-feed="" className="relative flex min-h-0 flex-1 flex-col">
      <FeedScroller
        id={key}
        label={t("feed.stream")}
        rows={rows}
        start={start}
        top={room.top}
        inset={room.inset}
        fade={pill}
        handle={scroller}
        onSeen={onSeen}
        onAway={setAway}
        onEnd={() => page.more && !page.busy && load(true)}
      />
      {pill ? (
        <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center">
          <button
            type="button"
            data-new-posts=""
            className="pointer-events-auto flex h-9 items-center gap-2 rounded-full bg-[var(--accent)] ps-1.5 pe-3.5 text-[13px] font-semibold text-[var(--accent-ink)] shadow-[var(--shadow)] max-md:h-10"
            onClick={() => scroller.current?.toTop()}
          >
            <span className="flex">
              {faces.map((c, i) => (
                <span key={c.id} className={cn("rounded-full border-2 border-[var(--accent)]", i > 0 && "-ms-2.5")}>
                  <ChannelAvatar channel={c} size={22} />
                </span>
              ))}
            </span>
            {t("feed.newPosts", { count: unread.length })}
            <Icon name="arrowUp" size={15} />
          </button>
        </div>
      ) : null}
    </div>
  )
}

/** The posts I saved, last saved first. */
const SavedStream = () => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const cards = useCards()
  const room = useRoom()
  const [page, setPage] = useState<{ busy: boolean; next: SavedCursor | null }>({ busy: true, next: null })
  const load = (before: SavedCursor | null) => {
    setPage({ busy: true, next: before })
    loadSaved(session, before).then(
      (next) => setPage({ busy: false, next }),
      (e: Error) => {
        setPage({ busy: false, next: null })
        toast(e.message)
      },
    )
  }
  useEffect(() => {
    load(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])
  const posts = (store.feed[SAVED_FEED] ?? NONE).filter((m) => isSaved(store, m.id))
  if (posts.length === 0) return <Note>{t(page.busy ? "common.loading" : "feed.savedEmpty")}</Note>
  return (
    <div data-feed="saved" className="relative flex min-h-0 flex-1 flex-col">
      <FeedScroller
        id={SAVED_FEED}
        label={t("feed.saved")}
        rows={cards(posts)}
        start={null}
        top={room.top}
        inset={room.top}
        fade={false}
        handle={null}
        onSeen={() => {}}
        onAway={() => {}}
        onEnd={() => page.next && !page.busy && load(page.next)}
      />
    </div>
  )
}
