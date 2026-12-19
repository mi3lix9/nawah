import {
  isChannelAdmin,
  type Channel,
  type ChannelId,
  type ChannelLink,
  type ChannelRole,
  type ChannelTopic,
  type ConversationId,
  type GroupId,
  type MemberId,
  type Message,
  type PersonId,
  type SectionId,
} from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { asPerson, dedupe } from "../util.ts"

// Plain-SQL pieces of Channels that the message, thread and conversation services share. No service lives here, so
// nothing depends on `ChannelService` just to ask who may read or comment.

export interface ChannelDb {
  readonly id: string
  readonly conversationId: string
  readonly name: string
  readonly handle: string | null
  readonly about: string | null
  readonly photoUpdatedAt: number | null
  readonly visibility: "public" | "private"
  readonly signPosts: boolean
  readonly comments: boolean
  readonly topics: ReadonlyArray<ChannelTopic>
  readonly createdAt: number
  readonly subscriberCount: number
}

export const CHANNEL_COLUMNS = `ch.id, ch.conversation_id, ch.name, ch.handle, ch.about, ch.photo_updated_at, ch.visibility,
  ch.sign_posts, ch.comments, ch.topics, ch.created_at,
  (SELECT count(*) FROM channel_members cm WHERE cm.channel_id = ch.id)::int AS subscriber_count`

export const toChannel = (r: ChannelDb): Channel => ({
  id: r.id as ChannelId,
  conversationId: r.conversationId as ConversationId,
  name: r.name,
  handle: r.handle,
  about: r.about,
  photoUpdatedAt: r.photoUpdatedAt,
  visibility: r.visibility,
  signPosts: r.signPosts,
  comments: r.comments,
  topics: r.topics,
  subscriberCount: r.subscriberCount,
  createdAt: r.createdAt,
})

export const loadChannels = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, ids: ReadonlyArray<string>) {
  const out = new Map<string, Channel>()
  if (ids.length === 0) return out
  const rows = yield* sql<ChannelDb>`
    SELECT ${sql.unsafe(CHANNEL_COLUMNS)} FROM channels ch WHERE ${sql.in("ch.id", dedupe(ids))}`
  for (const r of rows) out.set(r.id, toChannel(r))
  return out
})

/** The channels linked into a Group, as its members see them, in rooms order. */
export const linksOfGroup = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, groupId: GroupId) {
  const rows = yield* sql<
    ChannelDb & {
      linkSectionId: string | null
      linkPosition: number
      linkTopicIds: ReadonlyArray<string> | null
    }
  >`
    SELECT ${sql.unsafe(CHANNEL_COLUMNS)}, cl.section_id AS link_section_id, cl.position AS link_position,
           cl.topic_ids AS link_topic_ids
    FROM channel_links cl JOIN channels ch ON ch.id = cl.channel_id
    WHERE cl.group_id = ${groupId} ORDER BY cl.position, ch.id`
  return rows.map((r): ChannelLink => ({
    channelId: r.id as ChannelId,
    groupId,
    sectionId: r.linkSectionId as SectionId | null,
    position: r.linkPosition,
    topicIds: r.linkTopicIds,
    channel: toChannel(r),
  }))
})

/** What one member may do with one channel. `topics`: the topics they can read, null for all. */
export interface Access {
  readonly channelId: string
  readonly role: ChannelRole | null
  readonly canRead: boolean
  readonly canComment: boolean
  readonly admin: boolean
  readonly topics: ReadonlyArray<string> | null
  readonly comments: boolean
}

export const accessTo = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, channelId: string, memberId: string) {
  const [ch] = yield* sql<{ visibility: string; comments: boolean; role: ChannelRole | null }>`
    SELECT ch.visibility, ch.comments,
           (SELECT cm.role FROM channel_members cm WHERE cm.channel_id = ch.id AND cm.member_id = ${memberId}) AS role
    FROM channels ch WHERE ch.id = ${channelId}`
  if (!ch) return null
  const links = yield* sql<{ topicIds: ReadonlyArray<string> | null }>`
    SELECT cl.topic_ids FROM channel_links cl
    JOIN group_members gm ON gm.group_id = cl.group_id AND gm.member_id = ${memberId}
    WHERE cl.channel_id = ${channelId}`
  const linked = links.length > 0
  const everything = ch.role !== null || ch.visibility === "public" || links.some((l) => l.topicIds === null)
  const topics = everything ? null : dedupe(links.flatMap((l) => l.topicIds ?? []))
  const admin = isChannelAdmin(ch.role)
  return {
    channelId,
    role: ch.role,
    canRead: ch.role !== null || ch.visibility === "public" || linked,
    canComment: ch.comments && (ch.role !== null || linked),
    admin,
    topics,
    comments: ch.comments,
  } satisfies Access
})

/** `accessTo` for the channel behind a conversation; null when it isn't a channel's. */
export const accessToConversation = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  conversationId: string,
  memberId: string,
) {
  const [c] = yield* sql<{ channelId: string | null }>`
    SELECT channel_id FROM conversations WHERE id = ${conversationId} AND kind = 'channel'`
  if (!c?.channelId) return null
  return yield* accessTo(sql, c.channelId, memberId)
})

/** Can `access` read a post of this topic (`tag` null: a post without one)? */
export const topicVisible = (access: Pick<Access, "topics">, tag: string | null): boolean =>
  access.topics === null || (tag !== null && access.topics.includes(tag))

/** SQL for "this message (or the post its thread hangs on) is in a topic the reader may see". */
export const topicFilter = (sql: SqlClient.SqlClient, access: Pick<Access, "topics">, alias = "m") =>
  access.topics === null
    ? sql`TRUE`
    : access.topics.length === 0
      ? sql`FALSE`
      : sql`(CASE WHEN ${sql.unsafe(alias)}.thread_root_id IS NULL THEN ${sql.unsafe(alias)}.tags
              ELSE (SELECT r.tags FROM messages r WHERE r.id = ${sql.unsafe(alias)}.thread_root_id) END)[1] IN ${sql.in(access.topics)}`

/** Admin people and Bots of a channel. */
export const adminIds = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, channelId: string) {
  const rows = yield* sql<{ memberId: string }>`
    SELECT member_id FROM channel_members WHERE channel_id = ${channelId} AND role IN ('owner', 'admin')`
  return new Set(rows.map((r) => r.memberId))
})

export interface Audience {
  readonly admins: ReadonlySet<string>
  /** Everyone who gets its events, with the topics a link-only reader may see (null: all). */
  readonly people: ReadonlyArray<{ readonly person: PersonId; readonly topics: ReadonlyArray<string> | null }>
}

/** Who is told about the channel's messages: subscribers (all topics) and members of linked Groups (their link's topics). */
export const audienceOf = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, channelId: string) {
  const admins = yield* adminIds(sql, channelId)
  const subs = yield* sql<{ memberId: string }>`
    SELECT member_id FROM channel_members WHERE channel_id = ${channelId} AND member_id LIKE 'p\\_%'`
  const linked = yield* sql<{ memberId: string; topicIds: ReadonlyArray<string> | null }>`
    SELECT gm.member_id, cl.topic_ids FROM channel_links cl
    JOIN group_members gm ON gm.group_id = cl.group_id AND gm.member_id LIKE 'p\\_%'
    WHERE cl.channel_id = ${channelId}`
  const byPerson = new Map<string, ReadonlyArray<string> | null>()
  for (const s of subs) byPerson.set(s.memberId, null)
  for (const l of linked) {
    if (!byPerson.has(l.memberId)) byPerson.set(l.memberId, l.topicIds)
    else {
      const prev = byPerson.get(l.memberId)!
      // A subscriber (null) keeps everything; two links union their topics.
      if (prev !== null) byPerson.set(l.memberId, l.topicIds === null ? null : dedupe([...prev, ...l.topicIds]))
    }
  }
  return {
    admins,
    people: [...byPerson].map(([person, topics]) => ({ person: asPerson(person), topics })),
  } satisfies Audience
})

/** The channel behind a conversation, or null. */
export const channelOfConversation = (sql: SqlClient.SqlClient, conversationId: string) =>
  sql<{ channelId: string }>`
    SELECT channel_id FROM conversations WHERE id = ${conversationId} AND kind = 'channel'`.pipe(
    Effect.map(([r]) => r?.channelId ?? null),
  )

/** A post's topic: its single tag. A comment's is its post's. */
export const topicOfMessage = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, message: Message) {
  if (message.threadRootId === null) return message.tags[0] ?? null
  const [root] = yield* sql<{
    tags: ReadonlyArray<string>
  }>`SELECT tags FROM messages WHERE id = ${message.threadRootId}`
  return root?.tags[0] ?? null
})

/**
 * The message as `isAdmin` sees it: an unsigned post's author is the channel for everyone but its admins.
 * `signature` is already filled (internal form) for a signed post.
 */
export const maskPost = (message: Message, isAdmin: boolean): Message =>
  message.channelId === null || isAdmin || message.signature !== null
    ? message
    : { ...message, authorId: message.channelId as unknown as MemberId }

/** Fills `views`, `signature` and `channelId` handling for root posts, and (for a viewer) the masking. */
export const decoratePosts = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  messages: Array<Message>,
  /** The channel of each message's conversation (parallel to `messages`), null outside channels. */
  inChannel: ReadonlyArray<string | null>,
  viewer: string | null,
) {
  const posts = messages.filter((m) => m.channelId !== null)
  const channelIds = dedupe(inChannel.flatMap((c) => (c === null ? [] : [c])))
  if (channelIds.length === 0) return messages
  const info = yield* sql<{ id: string; signPosts: boolean }>`
    SELECT id, sign_posts FROM channels WHERE ${sql.in("id", channelIds)}`
  const signs = new Map(info.map((c) => [c.id, c.signPosts]))
  const adminIn = new Set<string>()
  if (viewer !== null)
    for (const r of yield* sql<{ channelId: string }>`
      SELECT channel_id FROM channel_members
      WHERE member_id = ${viewer} AND role IN ('owner', 'admin') AND ${sql.in("channel_id", channelIds)}`)
      adminIn.add(r.channelId)
  const views = new Map<string, number>()
  const names = new Map<string, string>()
  if (posts.length > 0) {
    // One grouped query for the page: distinct people whose read mark passed each post.
    for (const r of yield* sql<{ id: string; views: number }>`
      SELECT m.id, count(p.member_id)::int AS views FROM messages m
      LEFT JOIN participants p ON p.conversation_id = m.conversation_id AND p.last_read_seq >= m.seq AND p.member_id LIKE 'p\\_%'
      WHERE ${sql.in(
        "m.id",
        posts.map((m) => m.id),
      )} GROUP BY m.id`)
      views.set(r.id, r.views)
    const signed = posts.filter((m) => signs.get(m.channelId!) === true)
    if (signed.length > 0)
      for (const r of yield* sql<{ id: string; displayName: string }>`
        SELECT id, display_name FROM accounts WHERE ${sql.in("id", dedupe(signed.map((m) => m.authorId)))}`)
        names.set(r.id, r.displayName)
  }
  // The author a quoted post shows follows the same rule.
  const quotedChannels = new Map<string, { sign: boolean; channelId: string }>()
  const quotes = messages.flatMap((m, i) => (m.replyTo && inChannel[i] ? [m.replyTo.id] : []))
  if (quotes.length > 0)
    for (const r of yield* sql<{ id: string; channelId: string; signPosts: boolean }>`
      SELECT m.id, ch.id AS channel_id, ch.sign_posts FROM messages m
      JOIN channels ch ON ch.conversation_id = m.conversation_id
      WHERE ${sql.in("m.id", dedupe(quotes))} AND m.thread_root_id IS NULL`)
      quotedChannels.set(r.id, { sign: r.signPosts, channelId: r.channelId })
  return messages.map((m, i): Message => {
    const ch = inChannel[i]
    let out = m
    if (m.channelId !== null) {
      const signed = signs.get(m.channelId) === true
      out = {
        ...m,
        views: views.get(m.id) ?? 0,
        signature: signed ? (names.get(m.authorId) ?? null) : null,
      }
      if (viewer !== null) out = maskPost(out, adminIn.has(m.channelId))
    }
    const q = out.replyTo && ch ? quotedChannels.get(out.replyTo.id) : undefined
    if (q && out.replyTo && !q.sign && viewer !== null && !adminIn.has(q.channelId))
      out = { ...out, replyTo: { ...out.replyTo, authorId: q.channelId as unknown as MemberId } }
    return out
  })
})

/** Is the person an admin of the channel behind this conversation (false outside channels)? */
export const isAdminOfConversation = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  conversationId: string,
  memberId: string,
) {
  const a = yield* accessToConversation(sql, conversationId, memberId)
  return a?.admin ?? false
})
