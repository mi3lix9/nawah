// A Channel: its posts over the wallpaper, the newest at the end. Its bar floats over them with the Topics; under them the
// admins' composer, Mute for a subscriber, or Join. The same in Chats, in the Feed and in a Group.
import { amChannelAdmin, channelMuted, dayLabel, followsTopic, postsInTopic, sameDay, topicLabel } from "@nawah/client"
import type { Channel, ChannelRow } from "@nawah/contracts"
import { type ReactNode, useMemo, useState } from "react"
import { useLayout } from "../../app/layout.ts"
import { channelHref, type ChannelPage, openSide, quitPage, sideNow } from "../../app/nav.ts"
import { NotFoundPane } from "../../app/NotFoundPane.tsx"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import {
  Button,
  Capsule,
  cn,
  Empty,
  Failed,
  Icon,
  IconButton,
  Menu,
  type MenuItem,
  press,
  ScrollRow,
  useToast,
} from "../../ui/index.ts"
import { Composer } from "../conversation/Composer.tsx"
import { useAnnounced } from "../announce/useAnnounced.ts"
import { useOpenConversation } from "../conversation/load.ts"
import { useTailRows } from "../conversation/MessageList.tsx"
import { useHeight } from "../conversation/useHeight.ts"
import { ChannelAvatar } from "../shell/avatars.tsx"
import { copyLink, postsOf, subscribersLabel, useChannel, useChannelActions, usePosts } from "./data.ts"
import { ListButton } from "./ListButton.tsx"
import { PostCard } from "./PostCard.tsx"
import { PostList, type PostRow } from "./PostList.tsx"
import { Stand } from "./Stand.tsx"
import { Waiting } from "./Waiting.tsx"

const setTopic = (conversationId: string, topicId: string | null) =>
  setUi((u) => ({ channelTopic: { ...u.channelTopic, [conversationId]: topicId } }))

const openPage = (page: ChannelPage = "about") => openSide({ _tag: "channel", page })

/** All, then each Topic; the ones I don't follow say so. */
const Topics = ({ channel, row, value }: { channel: Channel; row: ChannelRow | null; value: string | null }) => (
  <ScrollRow role="group" aria-label={t("channel.topics")} className="gap-1 px-2 pb-1">
    {[null, ...channel.topics].map((topic) => {
      const id = topic?.id ?? null
      const off = topic !== null && row?.membership ? !followsTopic(row, topic.id) : false
      const label = topic ? topicLabel(topic) : t("ch.allTopics")
      return (
        <button
          key={id ?? "all"}
          type="button"
          aria-pressed={value === id}
          {...(off ? { "aria-label": `${label}, ${t("channel.notFollowed")}` } : {})}
          className="flex min-h-hit shrink-0 items-center"
          onClick={() => setTopic(channel.conversationId, id)}
        >
          <span
            className={cn(
              "flex h-9 min-w-hit items-center justify-center gap-1.5 rounded-pill px-3 text-sub font-medium whitespace-nowrap",
              press,
              value === id ? "bg-ink text-bg" : "text-ink",
            )}
          >
            <bdi>{label}</bdi>
            {off ? <Icon name="bellOff" size={16} /> : null}
          </span>
        </button>
      )
    })}
  </ScrollRow>
)

/** What can be done with a Channel, by who I am in it: on its page, and beside it in My Channels. */
export const useChannelMenu = (channel: Channel, row: ChannelRow | null) => {
  const act = useChannelActions()
  const toast = useToast()
  const member = row?.membership ?? null
  const muted = row ? channelMuted(row, Date.now()) : false
  const items: ReadonlyArray<MenuItem> = (
    [
      { value: "about", label: t(amChannelAdmin(row) ? "channel.settings" : "ch.about"), icon: "info" },
      member
        ? { value: "mute", label: t(muted ? "channel.unmute" : "channel.mute"), icon: muted ? "bell" : "bellOff" }
        : null,
      member ? { value: "showIn", label: t("channel.showIn"), icon: "panel" } : null,
      member && channel.topics.length > 0 ? { value: "follow", label: t("ch.topicsMine"), icon: "tag" } : null,
      channel.handle ? { value: "copy", label: t("ch.links"), icon: "link" } : null,
      member && member.role !== "owner"
        ? { value: "leave", label: t("channel.leave"), icon: "logout", danger: true, separated: true }
        : null,
    ] satisfies ReadonlyArray<MenuItem | null>
  ).filter((x) => x !== null)
  /** `open`: shows its own page. `left`: after leaving it. */
  const pick = (v: string, o: { readonly open: () => void; readonly left?: () => void }) => {
    switch (v) {
      case "about":
        return o.open()
      case "mute":
        return void act.mute(channel.id, muted ? null : "forever").catch(() => {})
      case "showIn":
        return openSheet({ _tag: "ShowIn", channelId: channel.id, join: false })
      case "follow":
        return openSheet({ _tag: "FollowTopics", channelId: channel.id })
      case "copy":
        return copyLink(channelHref(channel.id), toast)
      case "leave":
        act.leave(channel.id)
        return o.left?.()
    }
  }
  return { items, pick, muted }
}

const Head = ({ channel, row, topicId }: { channel: Channel; row: ChannelRow | null; topicId: string | null }) => {
  const { width } = useLayout()
  const { connection } = useSessionState()
  const menu = useChannelMenu(channel, row)
  const admin = amChannelAdmin(row)
  const offline = connection === "offline"
  return (
    <Capsule
      start={<ListButton />}
      photo={<ChannelAvatar channel={channel} size={36} />}
      title={channel.name}
      tag={menu.muted ? <Icon name="bellOff" size={16} className="text-ink-2" /> : null}
      sub={subscribersLabel(channel, width < 360)}
      onOpen={() => openPage()}
      openLabel={t(admin ? "channel.settings" : "ch.about")}
      end={
        <>
          <IconButton
            label={t("ch.search")}
            icon="search"
            className="text-ink"
            onClick={() => openSheet({ _tag: "SearchChannel", channelId: channel.id })}
          />
          <Menu
            label={t("channel.menu")}
            items={menu.items}
            onPick={(v) => menu.pick(v, { open: () => openPage(), left: quitPage })}
            trigger={<IconButton label={t("channel.menu")} icon="more" className="text-ink" />}
          />
        </>
      }
      below={
        channel.topics.length > 0 || offline ? (
          <>
            {channel.topics.length > 0 ? <Topics channel={channel} row={row} value={topicId} /> : null}
            {offline ? (
              <p role="status" className="m-0 flex items-center gap-2 px-4 py-2 text-meta text-ink-2">
                <Icon name="offline" size={18} />
                <span className="min-w-0 flex-1 wrap-anywhere">{t(admin ? "ch.offlineAdmin" : "offlinePosts")}</span>
              </p>
            ) : null}
          </>
        ) : null
      }
    />
  )
}

/** Over the admins' composer: the Topic of the post being written, and whether it is signed. */
const Writing = ({ channel }: { channel: Channel }) => {
  const topicId = useUi((u) => u.channelTopic[channel.conversationId] ?? null)
  const topic = channel.topics.find((x) => x.id === topicId) ?? null
  const label = topic ? topicLabel(topic) : t("channel.noTopic")
  return (
    <div className="mx-2 mb-1 flex items-center gap-2 px-1 text-sub">
      {channel.topics.length > 0 ? (
        <button
          type="button"
          aria-label={`${t("channel.postTopic")}: ${label}`}
          className={cn(
            "glass flex min-h-hit min-w-0 items-center gap-1.5 rounded-pill px-3 font-medium text-ink",
            press,
          )}
          onClick={() => openSheet({ _tag: "PostTopic", messageId: null, channelId: channel.id })}
        >
          <Icon name="tag" size={18} className="text-ink-2" />
          <bdi className="truncate">{label}</bdi>
          <Icon name="chevronDown" size={16} className="text-ink-2" />
        </button>
      ) : null}
      <span className="glass ms-auto rounded-pill px-3 py-1 text-meta text-ink-2">
        {t(channel.signPosts ? "ch.signed" : "ch.unsigned")}
      </span>
    </div>
  )
}

const Foot = ({ channel, row }: { channel: Channel; row: ChannelRow | null }) => {
  const act = useChannelActions()
  if (amChannelAdmin(row))
    return (
      <div data-admin-composer="">
        <Writing channel={channel} />
        <Composer conversationId={channel.conversationId} threadRootId={null} placeholder={t("channel.writePost")} />
      </div>
    )
  if (!row?.membership)
    return (
      <div className="flex justify-center p-2 pb-3">
        <Button variant="main" wide className="max-w-105" onClick={() => act.startJoin(channel.id)}>
          {t("channel.join")}
        </Button>
      </div>
    )
  const muted = channelMuted(row, Date.now())
  return (
    <div className="flex justify-center p-2 pb-3">
      <Button
        data-mute-bar=""
        className="glass min-h-12.5 min-w-45 text-ink"
        onClick={() => void act.mute(channel.id, muted ? null : "forever").catch(() => {})}
      >
        <Icon name={muted ? "bell" : "bellOff"} size={20} />
        {t(muted ? "channel.unmute" : "channel.mute")}
      </Button>
    </div>
  )
}

const Day = ({ at }: { at: number }) => (
  <div className="flex justify-center pt-1">
    <span className="glass rounded-pill px-3 py-1 text-meta font-medium text-ink-2">{dayLabel(at, Date.now())}</span>
  </div>
)

const Loaded = ({ channel, row }: { channel: Channel; row: ChannelRow | null }) => {
  const { store } = useSessionState()
  const { conversationId } = channel
  useOpenConversation(conversationId, true)
  useAnnounced(conversationId, null)
  const { failed, retry, older } = usePosts(conversationId)
  const tail = useTailRows(conversationId, null)
  const picked = useUi((u) => u.channelTopic[conversationId] ?? null)
  const topicId = channel.topics.some((x) => x.id === picked) ? picked : null
  const [top, head] = useHeight(channel.topics.length > 0 ? 116 : 72)
  const [bottom, foot] = useHeight(76)
  const loaded = store.messages[conversationId]
  // A link to a post opens its comments beside it: the list starts there too.
  const [linked] = useState(() => {
    const side = sideNow()
    return side?._tag === "thread" ? side.rootId : null
  })
  const rows = useMemo(() => {
    const posts = postsInTopic(postsOf(store, conversationId), topicId)
    return posts.map((m, i): PostRow => ({
      key: m.id,
      posts: [m.id],
      node: (
        <div className="mx-auto flex w-full max-w-166 flex-col gap-3 px-3 pt-3">
          {i === 0 || !sameDay(posts[i - 1]!.createdAt, m.createdAt) ? <Day at={m.createdAt} /> : null}
          <PostCard m={m} channel={channel} />
        </div>
      ),
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the posts of this conversation
  }, [loaded, topicId, channel])
  const all: ReadonlyArray<PostRow> = [
    ...rows,
    ...tail.map((r) => ({
      key: r.key,
      posts: [],
      node: <div className="mx-auto w-full max-w-166 px-3 pt-3">{r.node}</div>,
    })),
  ]
  const admin = amChannelAdmin(row)
  const none = (title: string, text?: string, action?: ReactNode) => (
    <Stand card top={top}>
      <Empty icon="megaphone" title={title} {...(text ? { text } : {})} action={action} />
    </Stand>
  )
  return (
    <section
      aria-label={channel.name}
      data-channel={channel.id}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div ref={head} className="absolute inset-x-0 top-0 z-20 p-2">
        <Head channel={channel} row={row} topicId={topicId} />
      </div>
      {!loaded && failed ? (
        <Stand card top={top}>
          <Failed title={t("ch.failed")} onRetry={retry} />
        </Stand>
      ) : !loaded ? (
        <Waiting top={top} end />
      ) : all.length > 0 ? (
        <PostList
          key={topicId ?? "all"}
          id={`${conversationId}:${topicId ?? "all"}`}
          label={t("channel.posts")}
          rows={all}
          start={linked !== null && rows.some((r) => r.key === linked) ? linked : null}
          fromEnd
          top={top}
          bottom={bottom + 8}
          onStart={older}
        />
      ) : topicId !== null ? (
        none(
          t("ch.noneTopic"),
          undefined,
          <Button onClick={() => setTopic(conversationId, null)}>{t("feed.showAll")}</Button>,
        )
      ) : (
        none(t("ch.none"), t(admin ? "ch.noneAdmin" : "ch.noneReader"))
      )}
      {loaded ? (
        <div ref={foot} className="absolute inset-x-0 bottom-0 z-20">
          <div className="mx-auto w-full max-w-column">
            <Foot channel={channel} row={row} />
          </div>
        </div>
      ) : null}
    </section>
  )
}

/** `/ch/…`, `/feed/…` or `/g/…/ch/…`. */
export const ChannelPane = ({ channelId }: { channelId: string }) => {
  const { row, channel, missing, failed, retry } = useChannel(channelId)
  if (channel && !missing) return <Loaded key={channel.id} channel={channel} row={row} />
  // The bar alone, while there is no Channel to name in it.
  return (
    <section aria-label={t("channel.one")} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="absolute inset-x-0 top-0 z-20 p-2">
        <Capsule start={<ListButton />} title={t("channel.one")} />
      </div>
      {missing ? (
        <Stand card top={72}>
          <NotFoundPane />
        </Stand>
      ) : failed ? (
        <Stand card top={72}>
          <Failed title={t("ch.failed")} onRetry={retry} />
        </Stand>
      ) : (
        <Waiting top={72} end />
      )}
    </section>
  )
}
