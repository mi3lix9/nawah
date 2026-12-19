// Channels and the Feed, for views on any platform. Pure, no DOM: which channels show in Chats and in the Feed, the
// Feed's stream (at most FEED_POSTS_PER_CHANNEL in a row per channel, then "+ N more"), topics, and the reducers for
// `channels.*`, `feed.*` and their live events.
import {
  type Channel,
  type ChannelRow,
  type ChannelShowIn,
  type ChannelTopic,
  FEED_POSTS_PER_CHANNEL,
  type FeedPrefs,
  type FolderDraft,
  isChannelAdmin,
  isMuted,
  type Message,
  showsInChats,
  showsInFeed,
} from "@nawah/contracts"
import type { Store } from "./store.ts"

// ---- reading ---------------------------------------------------------------------------------------------

/** A channel I subscribe to, or one I read without subscribing (a preview, a linked Group's room). */
export const channelRowById = (store: Store, channelId: string | null | undefined): ChannelRow | null =>
  channelId ? (store.channels[channelId] ?? store.channelPeeks[channelId] ?? null) : null

/** The channel itself, from my rows, peeks or a linked Group. */
export const channelById = (store: Store, channelId: string | null | undefined): Channel | null => {
  if (!channelId) return null
  const row = channelRowById(store, channelId)
  if (row) return row.channel
  for (const view of Object.values(store.groups)) {
    const link = view.channelLinks.find((l) => l.channelId === channelId)
    if (link) return link.channel
  }
  return null
}

export const channelOfConversation = (store: Store, conversationId: string | null | undefined): Channel | null => {
  if (!conversationId) return null
  for (const row of [...Object.values(store.channels), ...Object.values(store.channelPeeks)])
    if (row.channel.conversationId === conversationId) return row.channel
  for (const view of Object.values(store.groups))
    for (const link of view.channelLinks) if (link.channel.conversationId === conversationId) return link.channel
  return null
}

/** The message shows the channel as its author: an unsigned post (the server masked its author to the channel). */
export const isChannelAuthored = (m: Pick<Message, "channelId" | "authorId">): boolean =>
  m.channelId !== null && (m.authorId as string) === (m.channelId as string)

export const amChannelAdmin = (row: ChannelRow | null | undefined): boolean => isChannelAdmin(row?.membership?.role)

export const channelMuted = (row: ChannelRow, now: number): boolean => isMuted(row.membership?.mutedUntil ?? null, now)

/** The post's topic, when the channel still has it. */
export const postTopic = (channel: Pick<Channel, "topics"> | null, m: Pick<Message, "tags">): ChannelTopic | null => {
  const t = m.tags[0]
  return (t && channel?.topics.find((x) => x.id === t)) || null
}

/** I follow this topic (null follows every topic). */
export const followsTopic = (row: ChannelRow | null, topicId: string): boolean => {
  const topics = row?.membership?.topics ?? null
  return topics === null || topics.includes(topicId)
}

export const topicLabel = (t: ChannelTopic) => (t.emoji ? `${t.emoji} ${t.name}` : t.name)

export const channelActivity = (row: ChannelRow): number => row.lastPost?.createdAt ?? row.channel.createdAt

const byActivity = (a: ChannelRow, b: ChannelRow) => channelActivity(b) - channelActivity(a)

// ---- Chats and Feed --------------------------------------------------------------------------------------

/** Where the channel shows for me: with the Feed tab hidden, everything goes to Chats. */
export const effectiveShowIn = (store: Store, row: ChannelRow): ChannelShowIn | null => {
  if (!row.membership) return null
  return feedTabShown(store) ? row.membership.showIn : "chats"
}

/** `FeedPrefs.tab`: auto shows the tab once I subscribe to a channel. */
export const feedTabShown = (store: Pick<Store, "feedPrefs" | "channels">): boolean =>
  store.feedPrefs.tab === "shown" ||
  (store.feedPrefs.tab === "auto" && Object.values(store.channels).some((r) => r.membership !== null))

/** The folder takes this channel in Chats: every channel by type, or picked one by one. */
export const folderHasChannel = (folder: FolderDraft, channelId: string): boolean =>
  folder.types.channels || folder.channels.some((c) => c.channelId === channelId)

/** The folder is a Feed tab too: it holds channels. */
export const folderHasChannels = (folder: FolderDraft): boolean => folder.types.channels || folder.channels.length > 0

/** The folder's topic picks for a channel (null: every topic). */
export const folderTopics = (folder: FolderDraft, channelId: string): ReadonlyArray<string> | null =>
  folder.types.channels ? null : (folder.channels.find((c) => c.channelId === channelId)?.topicIds ?? null)

/**
 * Channel rows for the Chats list (set to Chats or Both), newest first. In a folder (null: All chats), those it takes,
 * with its "Exclude read" and "Exclude muted".
 */
export const chatsChannelRows = (store: Store, folderId: string | null, now: number): ReadonlyArray<ChannelRow> => {
  const folder = folderId === null ? null : (store.folders.folders.find((f) => f.id === folderId) ?? null)
  return Object.values(store.channels)
    .filter((row) => {
      const showIn = effectiveShowIn(store, row)
      if (showIn === null || !showsInChats(showIn)) return false
      if (!folder) return true
      if (!folderHasChannel(folder, row.channel.id)) return false
      if (folder.excludeRead && row.unreadPosts === 0) return false
      if (folder.excludeMuted && channelMuted(row, now)) return false
      return true
    })
    .sort(byActivity)
}

/** The Feed's sources (set to Feed or Both), newest first; in a folder, the channels it holds. */
export const feedSources = (store: Store, folderId: string | null): ReadonlyArray<ChannelRow> => {
  const folder = folderId === null ? null : (store.folders.folders.find((f) => f.id === folderId) ?? null)
  return Object.values(store.channels)
    .filter((row) => {
      if (!row.membership || !showsInFeed(row.membership.showIn)) return false
      return folder ? folderHasChannel(folder, row.channel.id) : true
    })
    .sort(byActivity)
}

/** Folders that are Feed tabs. */
export const feedFolders = (store: Store) => store.folders.folders.filter(folderHasChannels)

/** Unread posts across the Feed's sources (the tab's dot), muted ones not counted. */
export const feedUnread = (store: Store, folderId: string | null, now: number): number =>
  feedSources(store, folderId)
    .filter((r) => !channelMuted(r, now))
    .reduce((n, r) => n + r.unreadPosts, 0)

/** Where a page of `feed.posts` lives in `store.feed`. */
export const feedKey = (source: { readonly folderId: string | null; readonly channelId: string | null }) =>
  source.channelId ? `c:${source.channelId}` : source.folderId ? `f:${source.folderId}` : "all"

// ---- the stream ------------------------------------------------------------------------------------------

export type FeedFilter = "all" | "unread" | "media" | "comments"
export const FEED_FILTERS: ReadonlyArray<FeedFilter> = ["all", "unread", "media", "comments"]

/** The post is past my read mark in its channel. */
export const postUnread = (store: Store, m: Message): boolean => {
  const row = channelRowById(store, m.channelId)
  return row !== null && row.membership !== null && m.seq > row.lastReadSeq
}

export const hasMedia = (m: Message) => m.content?._tag === "media"

export const filterFeed = (store: Store, posts: ReadonlyArray<Message>, filter: FeedFilter): ReadonlyArray<Message> => {
  switch (filter) {
    case "all":
      return posts
    case "unread":
      return posts.filter((m) => postUnread(store, m))
    case "media":
      return posts.filter(hasMedia)
    case "comments":
      return posts.filter((m) => m.replyCount > 0)
  }
}

export type FeedItem =
  | { readonly _tag: "post"; readonly post: Message }
  /** The rest of a channel's run: "+ N more from X". */
  | { readonly _tag: "more"; readonly channelId: string; readonly count: number; readonly key: string }
  /** The read mark: the posts below were read. */
  | { readonly _tag: "caughtUp" }

/**
 * The stream, newest first: at most `perChannel` posts of one channel in a row, then a "more" item for the rest of
 * that run; "You're caught up" before the first read post when unread ones are above it. `unread` says which.
 */
export const groupFeed = (
  posts: ReadonlyArray<Message>,
  unread: (m: Message) => boolean,
  perChannel: number = FEED_POSTS_PER_CHANNEL,
): ReadonlyArray<FeedItem> => {
  const items: Array<FeedItem> = []
  let caughtUp = false
  let sawUnread = false
  let i = 0
  while (i < posts.length) {
    const channelId = posts[i]!.channelId
    let end = i
    while (end < posts.length && posts[end]!.channelId === channelId) end++
    const run = posts.slice(i, end)
    run.slice(0, perChannel).forEach((post) => {
      const isUnread = unread(post)
      if (!isUnread && sawUnread && !caughtUp) {
        items.push({ _tag: "caughtUp" })
        caughtUp = true
      }
      if (isUnread) sawUnread = true
      items.push({ _tag: "post", post })
    })
    if (run.length > perChannel)
      items.push({ _tag: "more", channelId: channelId ?? "", count: run.length - perChannel, key: run[perChannel]!.id })
    i = end
  }
  return items
}

/** The posts of one channel shown in a topic tab (null: All). */
export const postsInTopic = (posts: ReadonlyArray<Message>, topicId: string | null): ReadonlyArray<Message> =>
  topicId === null ? posts : posts.filter((m) => m.tags[0] === topicId)

// ---- reducers --------------------------------------------------------------------------------------------

/** `channels.get`, `join`, `setMembership` or a ChannelUpserted: mine when I'm subscribed, a peek otherwise. */
export const upsertChannel = (store: Store, row: ChannelRow): Store => {
  const id = row.channel.id as string
  if (row.membership) {
    const { [id]: _, ...peeks } = store.channelPeeks
    return { ...store, channels: { ...store.channels, [id]: row }, channelPeeks: peeks }
  }
  const { [id]: _, ...channels } = store.channels
  return { ...store, channels, channelPeeks: { ...store.channelPeeks, [id]: row } }
}

/** I left, was removed, or it was deleted: it goes from my lists (a linked Group still shows its link). */
export const removeChannel = (store: Store, channelId: string): Store => {
  const { [channelId]: _, ...channels } = store.channels
  const { [channelId]: __, ...channelPeeks } = store.channelPeeks
  const feed = Object.fromEntries(
    Object.entries(store.feed).map(([k, list]) => [k, list.filter((m) => m.channelId !== channelId)]),
  )
  return { ...store, channels, channelPeeks, feed }
}

/** The channel's settings changed (`channels.update`, `setPhoto`, `setTopics`): every copy of it follows. */
export const applyChannel = (store: Store, channel: Channel): Store => {
  const swap = (rows: Record<string, ChannelRow>) =>
    rows[channel.id] ? { ...rows, [channel.id]: { ...rows[channel.id]!, channel } } : rows
  return {
    ...store,
    channels: swap(store.channels),
    channelPeeks: swap(store.channelPeeks),
    groups: Object.fromEntries(
      Object.entries(store.groups).map(([k, v]) => [
        k,
        v.channelLinks.some((l) => l.channelId === channel.id)
          ? { ...v, channelLinks: v.channelLinks.map((l) => (l.channelId === channel.id ? { ...l, channel } : l)) }
          : v,
      ]),
    ),
  }
}

export const applyFeedPrefs = (store: Store, feedPrefs: FeedPrefs): Store => ({ ...store, feedPrefs })

const byNewest = (a: Message, b: Message) => b.createdAt - a.createdAt || (b.id < a.id ? -1 : 1)

/** A page of `feed.posts` for `key`: replaces the list when it is the first page, else joins it. */
export const applyFeedPage = (store: Store, key: string, page: ReadonlyArray<Message>, first: boolean): Store => {
  const ids = new Set(page.map((m) => m.id as string))
  const kept = first ? [] : (store.feed[key] ?? []).filter((m) => !ids.has(m.id))
  return { ...store, feed: { ...store.feed, [key]: [...kept, ...page].sort(byNewest) } }
}

/**
 * A post changed or arrived (MessageUpserted): loaded Feed lists swap it in, and a new one joins All and its channel's
 * list when the channel shows in the Feed (folder lists catch up when they're opened again).
 */
export const applyFeedPost = (store: Store, m: Message): Store => {
  if (m.channelId === null || m.threadRootId !== null) return store
  const row = store.channels[m.channelId]
  const toFeed = row?.membership ? showsInFeed(row.membership.showIn) : false
  let changed = false
  const feed: Record<string, ReadonlyArray<Message>> = {}
  for (const [key, list] of Object.entries(store.feed)) {
    const at = list.findIndex((x) => x.id === m.id)
    if (at >= 0) {
      changed = true
      feed[key] = m.deletedAt !== null ? list.filter((x) => x.id !== m.id) : list.map((x, i) => (i === at ? m : x))
    } else if (m.deletedAt === null && (key === `c:${m.channelId}` || (key === "all" && toFeed))) {
      changed = true
      feed[key] = [m, ...list].sort(byNewest)
    } else feed[key] = list
  }
  return changed ? { ...store, feed } : store
}

/** I read the channel up to `seq` on this device: its unread count goes down before the server says so. */
export const markChannelRead = (store: Store, conversationId: string, seq: number): Store => {
  const channel = channelOfConversation(store, conversationId)
  if (!channel) return store
  const row = store.channels[channel.id]
  if (!row || row.lastReadSeq >= seq) return store
  return {
    ...store,
    channels: {
      ...store.channels,
      [channel.id]: { ...row, lastReadSeq: seq, unreadPosts: seq >= (row.lastPost?.seq ?? 0) ? 0 : row.unreadPosts },
    },
  }
}
