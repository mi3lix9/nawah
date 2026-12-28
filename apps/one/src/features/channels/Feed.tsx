// The Feed tab: the posts of my Channels in one stream. Beside a conversation the list names my feeds and the stream is the
// page (`FeedPane`); with one pane the tab holds both.
import { emptyDraft, feedSources, SAVED_FEED } from "@nawah/client"
import { type ReactNode, useState } from "react"
import { useShell } from "../../app/shellContext.ts"
import { settingsHref, navigate, useAppRoute } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import {
  Capsule,
  cn,
  ContextMenu,
  Icon,
  IconButton,
  type IconName,
  KeepLive,
  Menu,
  Note,
  press,
  Row,
  RowGroup,
  ScrollRow,
  SearchPill,
  useToast,
} from "../../ui/index.ts"
import { Places, useFoundPlaces } from "../shell/Places.tsx"
import { ringInside } from "../../ui/press.ts"
import { useHeight } from "../conversation/useHeight.ts"
import { MyPhotoButton } from "../settings/AccountSheet.tsx"
import { TabHeader } from "../shell/TabHeader.tsx"
import { ChannelListRow } from "./ChannelListRow.tsx"
import { useChannelActions } from "./data.ts"
import { type FeedItem, useFeeds, usePickFeed } from "./feeds.ts"
import { ListButton } from "./ListButton.tsx"
import { OpenFeed } from "./Stream.tsx"
import { Unread } from "./Unread.tsx"
import { UnderTabs } from "../shell/UnderTabs.tsx"

const isFolder = (f: FeedItem) => f.id !== null && f.id !== SAVED_FEED
const newFolder = () => openSheet({ _tag: "EditFolder", folderId: null, preset: emptyDraft(), pick: "include" })
const editFolder = (folderId: string) => openSheet({ _tag: "EditFolder", folderId })

const useMarkRead = () => {
  const act = useChannelActions()
  const toast = useToast()
  return (id: string | null) =>
    void act.markFeedRead(id).then(
      () => toast(t("feed.allRead")),
      () => {},
    )
}

/** A Folder's feed: a right click or a long press edits it. The … beside the feeds has the same for the open one. */
const FeedContext = ({ feed, className, children }: { feed: FeedItem; className?: string; children: ReactNode }) => {
  const markRead = useMarkRead()
  if (!isFolder(feed)) return <div className={className}>{children}</div>
  return (
    <ContextMenu
      label={feed.name}
      {...(className ? { className } : {})}
      items={[
        { value: "edit", label: t("feed.editFolder"), icon: "folder" },
        { value: "read", label: t("feed.markAllRead"), icon: "checkCheck" },
      ]}
      onPick={(v) => (v === "edit" ? editFolder(feed.id!) : markRead(feed.id))}
    >
      {children}
    </ContextMenu>
  )
}

/** …: what acts on the open feed, and with one pane the Channels behind it (the list names them otherwise). */
const FeedMenu = () => {
  const { single } = useShell()
  const { open } = useFeeds()
  const markRead = useMarkRead()
  return (
    <Menu
      label={t("feed.menu")}
      title={{ lead: <Icon name="more" size={20} className="text-ink-2" />, name: t("feed.menu") }}
      items={[
        ...(open.id === SAVED_FEED
          ? []
          : [{ value: "read", label: t("feed.markAllRead"), icon: "checkCheck" as const }]),
        ...(single
          ? [
              { value: "mine", label: t("feed.mineTitle"), icon: "bullets" as const },
              { value: "find", label: t("channel.find"), icon: "search" as const },
              { value: "make", label: t("channel.new"), icon: "megaphone" as const },
            ]
          : []),
        isFolder(open)
          ? { value: "edit", label: t("feed.editFolder"), icon: "folder" as const, separated: true }
          : { value: "folder", label: t("feed.addFolder"), icon: "folderPlus" as const, separated: true },
        { value: "settings", label: t("feed.settings"), icon: "gear" },
      ]}
      onPick={(v) => {
        switch (v) {
          case "read":
            return markRead(open.id)
          case "mine":
            return openSheet({ _tag: "ManageChannels" })
          case "find":
            return openSheet({ _tag: "FindChannel" })
          case "make":
            return openSheet({ _tag: "NewChannel" })
          case "folder":
            return newFolder()
          case "edit":
            return editFolder(open.id!)
          case "settings":
            return void navigate(settingsHref("feed"))
        }
      }}
      trigger={<IconButton label={t("feed.menu")} icon="more" className="text-ink" />}
    />
  )
}

/** My Channels whose name matches, in place of the feeds or the stream while I search. */
const Found = ({ query, onGo }: { query: string; onGo: () => void }) => {
  const places = useFoundPlaces(query)
  const { store } = useSessionState()
  const route = useAppRoute()
  const q = query.trim().toLowerCase()
  const rows = feedSources(store, null).filter((r) => r.channel.name.toLowerCase().includes(q))
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-2">
      <KeepLive />
      <ul aria-label={t("feed.mineTitle")} className="m-0 flex list-none flex-col p-0">
        {rows.map((row) => (
          <li key={row.channel.id}>
            <ChannelListRow
              row={row}
              from="feed"
              active={route._tag === "Channel" && route.channelId === row.channel.id}
            />
          </li>
        ))}
      </ul>
      {rows.length === 0 ? (
        <p role="status" className="m-0 px-6 py-8 text-center text-sub text-muted">
          {t("feed.noChannels")}
        </p>
      ) : null}
      {places.length > 0 ? <Places places={places} query={query.trim()} onGo={onGo} /> : null}
      <RowGroup className="mx-2 mt-2">
        <Row
          icon="search"
          label={t("channel.find")}
          sub={t("feed.byHandle")}
          onClick={() => openSheet({ _tag: "FindChannel" })}
        />
      </RowGroup>
      <UnderTabs />
    </div>
  )
}

/** The tab. The search keeps its place when the window folds. */
export const FeedList = () => {
  const { single, listShown } = useShell()
  const [query, setQuery] = useState("")
  const rail = !single && !listShown
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {rail ? null : (
        <TabHeader
          title={t("feed.title")}
          lead={<MyPhotoButton />}
          action={
            <IconButton
              label={t("channel.new")}
              icon="megaphone"
              className="text-ink"
              onClick={() => openSheet({ _tag: "NewChannel" })}
            />
          }
        >
          <SearchPill label={t("feed.find")} value={query} onChange={setQuery} className="flex-1" />
        </TabHeader>
      )}
      {!rail && query.trim() !== "" ? (
        <Found query={query} onGo={() => setQuery("")} />
      ) : single ? (
        <OnePane />
      ) : (
        <Feeds rail={rail} />
      )}
    </div>
  )
}

/** One line of the list: a feed, or what to do about Channels. `rail`: only its icon. */
const Line = ({
  icon,
  emoji,
  label,
  current = false,
  fresh = false,
  rail,
  onClick,
}: {
  icon: IconName
  emoji?: string | null
  label: string
  current?: boolean
  fresh?: boolean
  rail: boolean
  onClick: () => void
}) => (
  <button
    type="button"
    {...(rail ? { "aria-label": label, title: label } : {})}
    aria-current={current ? "page" : undefined}
    className={cn(
      "flex min-h-hit w-full items-center gap-3 rounded-control text-start text-name text-ink aria-[current=page]:bg-selected",
      "hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]",
      rail ? "justify-center px-0" : "px-3",
      fresh ? "font-bold" : "font-medium",
      ringInside,
    )}
    onClick={onClick}
  >
    <span aria-hidden="true" className="relative flex w-6 shrink-0 justify-center text-ink-2">
      {emoji ? <span className="text-name">{emoji}</span> : <Icon name={icon} size={22} />}
      {rail && fresh ? <span className="absolute -end-1 -top-1 h-2 w-2 rounded-pill bg-accent" /> : null}
    </span>
    {rail ? null : (
      <>
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {label}
        </span>
        {fresh ? <Unread /> : null}
      </>
    )}
  </button>
)

const Feeds = ({ rail }: { rail: boolean }) => {
  const route = useAppRoute()
  const { store } = useSessionState()
  const { feeds, open } = useFeeds()
  const pick = usePickFeed()
  const none = feedSources(store, null).length === 0
  const channels = [
    ["bullets", "feed.mineTitle", "ManageChannels"],
    ["search", "channel.find", "FindChannel"],
    ["plus", "channel.new", "NewChannel"],
  ] as const
  return (
    <nav aria-label={t("feed.mine")} className={cn("min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-2", rail && "pt-3")}>
      <KeepLive />
      <ul className="m-0 flex list-none flex-col p-0">
        {feeds.map((f) => (
          <li key={f.id ?? "all"}>
            <FeedContext feed={f}>
              <Line
                icon={f.icon}
                emoji={f.emoji}
                label={f.name}
                current={route._tag === "Feed" && open.id === f.id}
                fresh={f.fresh}
                rail={rail}
                onClick={() => pick(f.id)}
              />
            </FeedContext>
          </li>
        ))}
      </ul>
      {rail ? (
        <div className="mx-2 my-2 h-px bg-rule" />
      ) : (
        <h2 className="m-0 px-3 pt-4 pb-1 text-meta font-semibold text-muted">{t("listKind.channels")}</h2>
      )}
      <ul className="m-0 flex list-none flex-col p-0">
        {channels.slice(none ? 1 : 0).map(([icon, label, _tag]) => (
          <li key={label}>
            <Line icon={icon} label={t(label)} rail={rail} onClick={() => openSheet({ _tag })} />
          </li>
        ))}
      </ul>
    </nav>
  )
}

const OnePane = () => {
  const { feeds, open } = useFeeds()
  const { store, connection } = useSessionState()
  const pick = usePickFeed()
  const none = Object.keys(store.channels).length === 0
  return (
    <>
      {none ? null : (
        <div className="flex shrink-0 items-center pe-2">
          <ScrollRow role="group" aria-label={t("feed.mine")} className="items-center gap-1 px-3 pb-1">
            {feeds.map((f) => {
              const on = open.id === f.id
              return (
                <FeedContext key={f.id ?? "all"} feed={f} className="flex shrink-0">
                  <button
                    type="button"
                    aria-pressed={on}
                    data-feed-item={f.id ?? "all"}
                    className="flex min-h-hit min-w-hit items-center justify-center rounded-pill"
                    onClick={() => pick(f.id)}
                  >
                    <span
                      className={cn(
                        "flex h-9 items-center gap-1.5 rounded-pill px-3 text-sub font-medium whitespace-nowrap",
                        press,
                        on ? "bg-ink text-bg" : "text-ink",
                      )}
                    >
                      {f.emoji ? <span aria-hidden="true">{f.emoji}</span> : null}
                      <bdi>{f.name}</bdi>
                      {f.fresh ? (
                        <span
                          role="img"
                          aria-label={t("common.unread")}
                          className={cn("h-2 w-2 rounded-pill", on ? "bg-bg" : "bg-accent")}
                        />
                      ) : null}
                    </span>
                  </button>
                </FeedContext>
              )
            })}
          </ScrollRow>
          <FeedMenu />
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col bg-[color-mix(in_srgb,var(--ink)_5%,transparent)]">
        {connection === "offline" && !none ? <Note className="mx-3 mt-2">{t("offlinePosts")}</Note> : null}
        <OpenFeed feed={open} top={0} card={false} />
      </div>
    </>
  )
}

/** The page beside the list. With one pane the tab has the stream. */
export const FeedPane = () => {
  const { store, connection } = useSessionState()
  const { single } = useShell()
  const { open } = useFeeds()
  const [height, head] = useHeight(72)
  if (single) return null
  const count = open.id === SAVED_FEED ? 0 : feedSources(store, open.id).length
  return (
    <section aria-label={t("feed.title")} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={head} className="absolute inset-x-0 top-0 z-20 p-2">
        <Capsule
          start={<ListButton />}
          title={open.id === null ? t("feed.title") : open.name}
          sub={
            open.id === SAVED_FEED
              ? t("feed.savedAbout")
              : count === 0
                ? t("feed.noneYet")
                : t("feed.channels", { count })
          }
          end={<FeedMenu />}
          below={connection === "offline" ? <Note className="bg-transparent px-4">{t("offlinePosts")}</Note> : null}
        />
      </div>
      <OpenFeed feed={open} top={height} card />
    </section>
  )
}
