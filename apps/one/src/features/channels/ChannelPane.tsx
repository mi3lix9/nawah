// A channel: the top bar (photo, name, subscribers; search, mute, ⋯), topic tabs when it has topics, its posts as
// cards over the wallpaper, oldest first like a chat, and at the bottom the admins' composer (with a topic chip), a
// Mute/Unmute bar for subscribers, or Join for a reader who isn't one. The same pane in Chats, the Feed and a Group.
import { amChannelAdmin, channelMuted, followsTopic, postsInTopic, topicLabel } from "@nawah/client"
import type { Channel, ChannelRow, ChannelTopic } from "@nawah/contracts"
import { One } from "one"
import { type ReactNode } from "react"
import { insets, ownTopBar } from "../../app/chrome.ts"
import { channelHref, feedHref, goHome, homeHref, navigate, roomsHref } from "../../app/nav.ts"
import { NotFoundPane } from "../../app/NotFoundPane.tsx"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, IconButton, Menu, useToast } from "../../ui/index.ts"
import { Composer } from "../conversation/Composer.tsx"
import { Doodles } from "../conversation/Doodles.tsx"
import { useOpenConversation } from "../conversation/load.ts"
import { useTailRows } from "../conversation/MessageList.tsx"
import { Scroller } from "../conversation/Scroller.tsx"
import { SearchField } from "../conversation/Search.tsx"
import { BackPill, ChatTitle, TopBar } from "../conversation/topbar.tsx"
import { ChannelAvatar } from "../shell/avatars.tsx"
import { absoluteHref } from "../shell/platform.ts"
import { postsOf, subscribersLabel, useChannel, useChannelActions } from "./data.ts"
import { PostCard } from "./PostCard.tsx"

const web = process.env.ONE_PLATFORM === "web"

const Frame = ({ children }: { children: ReactNode }) =>
  web ? (
    children
  ) : (
    <div className="chat-wallpaper relative flex min-h-0 flex-1 flex-col" style={insets}>
      <Doodles />
      {children}
    </div>
  )

const tabClass = (active: boolean, faded: boolean) =>
  cn(
    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]",
    active
      ? "bg-[var(--accent)] font-semibold text-[var(--accent-ink)]"
      : "glass font-medium text-[var(--ink-2)] hover:text-[var(--ink)]",
    faded && !active && "opacity-55",
  )

/** All, then each topic (the ones I don't follow faded). Nothing for a channel without topics. */
export const TopicTabs = ({
  channel,
  row,
  value,
  onChange,
  counts,
}: {
  channel: Channel
  row: ChannelRow | null
  value: string | null
  onChange: (topicId: string | null) => void
  counts?: Readonly<Record<string, number>>
}) =>
  channel.topics.length === 0 ? null : (
    <div
      role="tablist"
      aria-label={t("channel.topics")}
      data-topic-tabs=""
      className="flex shrink-0 items-center gap-1.5 overflow-x-auto px-3 py-2 [scrollbar-width:none]"
    >
      <button
        type="button"
        role="tab"
        aria-selected={value === null}
        className={tabClass(value === null, false)}
        onClick={() => onChange(null)}
      >
        {t("feed.filter.all")}
      </button>
      {channel.topics.map((topic: ChannelTopic) => {
        const faded = row?.membership ? !followsTopic(row, topic.id) : false
        const n = counts?.[topic.id] ?? 0
        return (
          <button
            key={topic.id}
            type="button"
            role="tab"
            aria-selected={value === topic.id}
            aria-label={faded ? `${topicLabel(topic)}, ${t("channel.notFollowed")}` : topicLabel(topic)}
            className={tabClass(value === topic.id, faded)}
            onClick={() => onChange(topic.id)}
          >
            <span dir="auto">{topicLabel(topic)}</span>
            {n > 0 ? (
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[11px] font-semibold text-[var(--accent-ink)]">
                {n}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )

/** The ⋯ menu's items for the channel, by who I am in it. */
const menuItems = (row: ChannelRow | null, channel: Channel) => {
  const admin = amChannelAdmin(row)
  const member = row?.membership ?? null
  return [
    member ? { value: "showIn", label: t("channel.showIn"), icon: "panel" as const } : null,
    member && channel.topics.length > 0
      ? { value: "follow", label: t("channel.followTopics"), icon: "tag" as const }
      : null,
    admin ? { value: "topics", label: t("channel.manageTopics"), icon: "tag" as const } : null,
    { value: "settings", label: admin ? t("channel.settings") : t("channel.info"), icon: "info" as const },
    channel.handle ? { value: "copy", label: t("ctx.copyLink"), icon: "link" as const } : null,
    member && member.role !== "owner"
      ? { value: "leave", label: t("channel.leave"), icon: "logout" as const, danger: true, separated: true }
      : null,
  ].filter((x) => x !== null)
}

const ChannelHeader = ({
  channel,
  row,
  backHref,
  conversationId,
}: {
  channel: Channel
  row: ChannelRow | null
  backHref: string
  conversationId: string
}) => {
  const act = useChannelActions()
  const toast = useToast()
  const muted = row ? channelMuted(row, Date.now()) : false
  const following =
    row?.membership?.topics && channel.topics.length > 0
      ? t("channel.followingOf", { count: row.membership.topics.length, total: channel.topics.length })
      : null
  return (
    <TopBar
      back={<BackPill href={backHref} />}
      title={
        <ChatTitle
          avatar={<ChannelAvatar channel={channel} size={40} />}
          name={channel.name}
          after={
            <span aria-hidden="true" className="text-sm">
              📢
            </span>
          }
          sub={[subscribersLabel(channel), channel.handle ? `@${channel.handle}` : null, following]
            .filter(Boolean)
            .join(" · ")}
          label={t("channel.info")}
          onClick={() => openSheet({ _tag: "ChannelSettings", channelId: channel.id })}
        />
      }
      actions={
        <>
          <SearchField conversationId={conversationId} label={t("channel.search", { name: channel.name })} />
          {row?.membership ? (
            <IconButton
              label={muted ? t("channel.unmute") : t("channel.mute")}
              icon={muted ? "bellOff" : "bell"}
              onClick={() => void act.mute(channel.id, muted ? null : "forever")}
            />
          ) : null}
          <Menu
            label={t("channel.menu")}
            items={menuItems(row, channel)}
            onPick={(v) => {
              switch (v) {
                case "showIn":
                  return openSheet({ _tag: "ShowIn", channelId: channel.id, join: false })
                case "follow":
                  return openSheet({ _tag: "FollowTopics", channelId: channel.id })
                case "topics":
                  return openSheet({ _tag: "ManageTopics", channelId: channel.id })
                case "settings":
                  return openSheet({ _tag: "ChannelSettings", channelId: channel.id })
                case "copy":
                  return void One.Clipboard.setString(absoluteHref(channelHref(channel.id))).then((ok) =>
                    toast(ok ? t("common.copied") : t("copyFailed")),
                  )
                case "leave":
                  return void act.leave(channel.id).then(goHome)
              }
            }}
            trigger={
              <button
                type="button"
                aria-label={t("channel.menu")}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--hover)]"
              >
                <Icon name="more" size={18} />
              </button>
            }
          />
        </>
      }
    />
  )
}

const BarFrame = ({ children }: { children: ReactNode }) => (
  <div className="m-2 flex items-center justify-center gap-3 rounded-2xl border border-[var(--rule)] bg-[color-mix(in_srgb,var(--bg)_90%,transparent)] px-4 py-2.5 text-sm shadow-xs backdrop-blur-md">
    {children}
  </div>
)

/** Admins write posts: the topic chip (from the open tab) above the chat's own composer. */
const AdminComposer = ({ channel, conversationId }: { channel: Channel; conversationId: string }) => {
  const topicId = useUi((u) => u.channelTopic[conversationId] ?? null)
  const topic = channel.topics.find((x) => x.id === topicId) ?? null
  const set = (id: string | null) => setUi((u) => ({ channelTopic: { ...u.channelTopic, [conversationId]: id } }))
  return (
    <div data-admin-composer="">
      <div className="flex items-center gap-2 px-4 pt-1 text-xs text-[var(--muted)]">
        {channel.topics.length > 0 ? (
          <Menu
            label={t("channel.postTopic")}
            items={[
              { value: "", label: t("channel.noTopic"), checked: topic === null },
              ...channel.topics.map((x) => ({ value: x.id, label: topicLabel(x), checked: x.id === topicId })),
            ]}
            onPick={(v) => set(v === "" ? null : v)}
            side="top"
            align="start"
            trigger={
              <button
                type="button"
                data-topic-picker=""
                className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 font-semibold text-[var(--accent)]"
              >
                {topic ? topicLabel(topic) : t("channel.noTopic")}
                <Icon name="chevronDown" size={13} />
              </button>
            }
          />
        ) : null}
        <span className="inline-flex items-center gap-1">
          <Icon name="edit" size={12} />
          {channel.signPosts ? t("channel.signedOn") : t("channel.signedOff")}
        </span>
      </div>
      <Composer conversationId={conversationId} threadRootId={null} placeholder={t("channel.writePost")} />
    </div>
  )
}

const BottomBar = ({
  channel,
  row,
  conversationId,
}: {
  channel: Channel
  row: ChannelRow | null
  conversationId: string
}) => {
  const act = useChannelActions()
  if (amChannelAdmin(row)) return <AdminComposer channel={channel} conversationId={conversationId} />
  if (!row?.membership)
    return (
      <div className="m-2 flex justify-center">
        <Button
          variant="primary"
          className="h-11 w-full max-w-[600px] rounded-full text-[15px]"
          onClick={() => act.startJoin(channel.id)}
        >
          {t("channel.join")}
        </Button>
      </div>
    )
  const muted = channelMuted(row, Date.now())
  return (
    <BarFrame>
      <button
        type="button"
        data-mute-bar=""
        className="flex flex-1 items-center justify-center gap-2 font-semibold text-[var(--accent)]"
        onClick={() => void act.mute(channel.id, muted ? null : "forever")}
      >
        <Icon name={muted ? "bell" : "bellOff"} size={16} />
        {muted ? t("channel.unmute") : t("channel.mute")}
      </button>
    </BarFrame>
  )
}

const LoadedChannel = ({ channel, row, backHref }: { channel: Channel; row: ChannelRow | null; backHref: string }) => {
  const { store } = useSessionState()
  const conversationId = channel.conversationId
  useOpenConversation(conversationId)
  const tail = useTailRows(conversationId, null)
  const topicId = useUi((u) => u.channelTopic[conversationId] ?? null)
  const shownTopic = channel.topics.some((x) => x.id === topicId) ? topicId : null
  const loaded = store.messages[conversationId]
  const posts = postsInTopic(postsOf(store, conversationId), shownTopic)
  const unread = (seq: number) => row?.membership != null && seq > row.lastReadSeq
  return (
    <Frame>
      <section
        aria-label={channel.name}
        data-channel={channel.id}
        className="glass-frame flex min-h-0 min-w-0 flex-1 flex-col"
      >
        {ownTopBar ? (
          <ChannelHeader channel={channel} row={row} backHref={backHref} conversationId={conversationId} />
        ) : null}
        <TopicTabs
          channel={channel}
          row={row}
          value={shownTopic}
          onChange={(id) => setUi((u) => ({ channelTopic: { ...u.channelTopic, [conversationId]: id } }))}
        />
        {!loaded ? (
          <div role="status" className="flex flex-1 items-center justify-center text-sm text-[var(--muted)]">
            {t("common.loading")}
          </div>
        ) : (
          <Scroller
            glass
            label={t("channel.posts")}
            listClassName="pt-3 pb-2"
            empty={
              posts.length === 0 ? (
                <li className="px-6 py-16 text-center text-sm">
                  <span className="glass rounded-full px-3 py-1.5 text-[var(--muted)]">
                    {shownTopic ? t("channel.noPostsTopic") : t("channel.noPosts")}
                  </span>
                </li>
              ) : null
            }
            rows={[
              ...posts.map((m) => ({
                key: m.id,
                at: m.createdAt,
                node: (
                  <li className="px-3 py-1.5">
                    <div className="mx-auto w-full max-w-[640px]">
                      <PostCard m={m} channel={channel} unread={unread(m.seq)} />
                    </div>
                  </li>
                ),
              })),
              ...tail,
            ]}
          />
        )}
        <BottomBar channel={channel} row={row} conversationId={conversationId} />
      </section>
    </Frame>
  )
}

/** `/ch/…`, `/feed/…` or `/g/…/ch/…`. */
export const ChannelPane = ({
  channelId,
  from,
}: {
  channelId: string
  from: "chats" | "feed" | { groupId: string }
}) => {
  const { row, channel, missing } = useChannel(channelId)
  const { store } = useSessionState()
  if (missing && !channel) return <NotFoundPane />
  if (!channel)
    return (
      <div role="status" className="flex flex-1 items-center justify-center text-sm text-[var(--muted)]">
        {t("common.loading")}
      </div>
    )
  const backHref = from === "chats" ? homeHref : from === "feed" ? feedHref : roomsHref(store, from.groupId)
  return <LoadedChannel key={channel.id} channel={channel} row={row} backHref={backHref} />
}

/** Opens a channel in the tab I'm in. */
export const openChannel = (channelId: string, from: "chats" | "feed") => void navigate(channelHref(channelId, from))
