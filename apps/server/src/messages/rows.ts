import { MESSAGE_AGENT_DEFAULTS } from "@nawah/contracts"
import {
  GROUP_EVENT_REF,
  REPLY_EXCERPT,
  type BotId,
  type ConversationId,
  type MemberId,
  type Mention,
  type Message,
  type MessageId,
  type NewContent,
  type ReplyTo,
  type Reaction,
  type StickerSpan,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { decoratePosts } from "../channels/shared.ts"
import { loadLinkPreviews } from "../links/LinkPreviews.ts"
import { loadStickers } from "../stickers/shared.ts"
import { loadStoryRefs } from "../stories/refs.ts"
import { PAGE_IMAGES_PENDING_MS, type StoredPageImage } from "../media/pageImages.ts"
import { now } from "../util.ts"
import { withoutHidden, withoutWithheld } from "./hides.ts"
import { contentSummary, loadContents, MEDIA_COLUMNS, type MediaRow, toMedia } from "./content.ts"

export interface MessageRow {
  readonly id: string
  readonly conversationId: string
  readonly seq: number
  readonly authorId: string
  readonly kind: string
  readonly body: string
  readonly threadRootId: string | null
  readonly alsoSentToRoom: boolean
  readonly replyToId: string | null
  readonly forwardedFrom: string | null
  readonly forwardedName: string | null
  /** Whose name `forwardedName` is, when it is a person's; only the server knows (migration 0074). */
  readonly forwardedPerson: string | null
  readonly deciderId: string | null
  readonly mentions: ReadonlyArray<Mention>
  readonly stickers: ReadonlyArray<StickerSpan>
  readonly replyCount: number
  readonly lastReplyAt: number | null
  readonly threadTitle: string | null
  readonly tags: ReadonlyArray<string>
  /** The channel of this message's conversation (any message of it, comments too), null elsewhere. */
  readonly channelId: string | null
  readonly threadClosedAt: number | null
  readonly threadClosedBy: string | null
  readonly botTurnId: string | null
  readonly ref: string | null
  readonly streaming: boolean
  readonly editedAt: number | null
  readonly deletedAt: number | null
  readonly createdAt: number
  readonly content: NewContent | null
  readonly pollClosedAt: number | null
  readonly storyId: string | null
  readonly storyReaction: string | null
  readonly linkUrl: string | null
  readonly askedBy: string | null
  readonly visibility: string
  readonly via: string | null
  readonly threadOwner: string | null
  readonly automation: Message["automation"]
  readonly pageImages: ReadonlyArray<StoredPageImage> | null
}

export const MESSAGE_COLUMNS =
  "m.id, m.conversation_id, m.seq, m.author_id, m.kind, m.body, m.thread_root_id, m.also_sent_to_room, m.reply_to_id, m.forwarded_from, m.forwarded_name, m.forwarded_person, m.decider_id, m.mentions, m.stickers, m.reply_count, m.last_reply_at, m.thread_title, m.tags, (SELECT cc.channel_id FROM conversations cc WHERE cc.id = m.conversation_id) AS channel_id, m.thread_closed_at, m.thread_closed_by, m.bot_turn_id, m.ref, m.streaming, m.edited_at, m.deleted_at, m.created_at, m.content, m.poll_closed_at, m.story_id, m.story_reaction, m.link_url, m.asked_by, m.visibility, m.via, m.thread_owner, m.automation, m.page_images"

/** In the stored body of a Group removal whose remover only admins see (GroupNotices). */
export const ACTOR_FOR_ADMINS = '"actorFor":"admins"'

const adminsOnly = (r: MessageRow) =>
  r.kind === "system" && r.ref === GROUP_EVENT_REF && r.body.includes(ACTOR_FOR_ADMINS)

/** The removal as someone who isn't an admin reads it: no remover. */
const withoutActor = (body: string): string => {
  const { actor: _actor, actorFor: _for, ...rest } = JSON.parse(body) as Record<string, unknown>
  return JSON.stringify(rest)
}

/**
 * A viewer who is nobody's admin: a channel's unsigned posts show the channel as their author. `null` is the server's
 * own view (the real author), only for what is then published per recipient (see `publishInConversation`).
 */
export const NON_ADMIN_VIEWER = "!reader"

/** The fetched images of the pages among `rows`, by message id; null for a page whose images are still on their way. */
const loadPageImages = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, rows: ReadonlyArray<MessageRow>) {
  const out = new Map<string, Message["pageImages"]>()
  const pages = rows.filter((r) => r.kind === "bot-html" && r.deletedAt === null)
  if (pages.length === 0) return out
  const ids = [...new Set(pages.flatMap((r) => (r.pageImages ?? []).map((i) => i.mediaId)))]
  const media = new Map(
    (ids.length === 0
      ? []
      : yield* sql<MediaRow>`SELECT ${sql.unsafe(MEDIA_COLUMNS)} FROM media WHERE ${sql.in("id", ids)}`
    ).map((m) => [m.id, toMedia(m)]),
  )
  const t = yield* now
  for (const r of pages) {
    if (r.pageImages === null) out.set(r.id, t - r.createdAt < PAGE_IMAGES_PENDING_MS ? null : [])
    else
      out.set(
        r.id,
        r.pageImages.flatMap(({ url, mediaId }) => (media.has(mediaId) ? [{ url, media: media.get(mediaId)! }] : [])),
      )
  }
  return out
})

/**
 * Rows to wire Messages as `viewer` reads them (a poll shows the viewer's own votes, a channel's unsigned posts hide
 * their author from non-admins, what the viewer hid isn't quoted), with reactions and content loaded in a query each.
 */
export const loadMessages = (sql: SqlClient.SqlClient, rows: ReadonlyArray<MessageRow>, viewer: string | null = null) =>
  Effect.gen(function* () {
    if (rows.length === 0) return [] as Array<Message>
    // One kind per sticker, else per emoji: a sticker never merges with its fallback, or with another sticker's.
    const reactions = yield* sql<{
      messageId: string
      stickerId: string | null
      emoji: string
      memberIds: Array<string>
    }>`
      SELECT message_id, sticker_id, (array_agg(emoji ORDER BY created_at))[1] AS emoji,
             array_agg(member_id ORDER BY created_at) AS member_ids
      FROM reactions WHERE ${sql.in(
        "message_id",
        rows.map((r) => r.id),
      )}
      GROUP BY message_id, sticker_id, COALESCE(sticker_id, emoji)
      ORDER BY min(created_at), COALESCE(sticker_id, emoji)`
    const live = rows.filter((r) => r.deletedAt === null)
    const stickers = yield* loadStickers(sql, [
      ...live.flatMap((r) => r.stickers.map((s) => s.stickerId)),
      ...reactions.flatMap((r) => (r.stickerId === null ? [] : [r.stickerId])),
    ])
    const byMessage = new Map<string, Array<Reaction>>()
    for (const r of reactions) {
      const list = byMessage.get(r.messageId) ?? []
      const sticker = r.stickerId === null ? null : stickers.get(r.stickerId)!
      list.push({ emoji: sticker?.tags[0] ?? r.emoji, memberIds: r.memberIds as Array<MemberId>, sticker })
      byMessage.set(r.messageId, list)
    }
    const quotedIds = [...new Set(rows.flatMap((r) => (r.replyToId ? [r.replyToId] : [])))]
    const quoted = new Map<string, ReplyTo>()
    if (quotedIds.length > 0) {
      const found = yield* sql<{
        id: string
        authorId: string
        body: string
        deletedAt: number | null
        content: NewContent | null
        pollClosedAt: number | null
      }>`
        SELECT id, author_id, CASE WHEN kind = 'bot-html' THEN COALESCE(ref, '') ELSE body END AS body, deleted_at, content, poll_closed_at FROM messages WHERE ${sql.in("id", quotedIds)}`
      const quotedContents = yield* loadContents(sql, found, null)
      for (const q of found)
        quoted.set(q.id, {
          id: q.id as MessageId,
          authorId: q.authorId as MemberId,
          excerpt:
            q.deletedAt !== null
              ? ""
              : (quotedContents.has(q.id) ? contentSummary(quotedContents.get(q.id)!, q.body) : q.body).slice(
                  0,
                  REPLY_EXCERPT,
                ),
          deleted: q.deletedAt !== null,
        })
    }
    const contents = yield* loadContents(sql, rows, viewer)
    // A removal's remover, when only admins see it: kept for the viewer only where they are owner or admin.
    const hidden = rows.filter(adminsOnly)
    const adminIn = new Set<string>()
    if (hidden.length > 0 && viewer !== null)
      for (const r of yield* sql<{ conversationId: string }>`
        SELECT r.conversation_id FROM rooms r JOIN group_members gm ON gm.group_id = r.group_id
        WHERE ${sql.in("r.conversation_id", [...new Set(hidden.map((h) => h.conversationId))])}
          AND gm.member_id = ${viewer} AND gm.role IN ('owner', 'admin')`)
        adminIn.add(r.conversationId)
    const pageImages = yield* loadPageImages(sql, rows)
    const stories = yield* loadStoryRefs(sql, rows, viewer)
    const links = yield* loadLinkPreviews(
      sql,
      rows.flatMap((r) => (r.linkUrl !== null && r.deletedAt === null ? [r.linkUrl] : [])),
    )
    // The shared pin only (a "for me only" pin never shows on the message); one query by the partial unique index.
    const pins = new Map<string, { pinnedAt: number; pinnedBy: string }>()
    for (const p of yield* sql<{ messageId: string; pinnedAt: number; pinnedBy: string }>`
      SELECT message_id, pinned_at, pinned_by FROM message_pins
      WHERE member_id IS NULL AND ${sql.in(
        "message_id",
        rows.map((r) => r.id),
      )}`)
      pins.set(p.messageId, p)
    const wired = rows.map((r): Message => ({
      ...MESSAGE_AGENT_DEFAULTS,
      askedBy: r.askedBy as BotId | null,
      visibility: r.visibility as Message["visibility"],
      via: r.via as Message["via"],
      threadOwner: r.threadOwner as MemberId | null,
      automation: r.automation ?? null,
      id: r.id as MessageId,
      conversationId: r.conversationId as ConversationId,
      seq: r.seq,
      authorId: r.authorId as MemberId,
      kind: r.kind as Message["kind"],
      body: adminsOnly(r) && !adminIn.has(r.conversationId) ? withoutActor(r.body) : r.body,
      threadRootId: r.threadRootId as MessageId | null,
      alsoSentToRoom: r.alsoSentToRoom,
      replyTo: (r.replyToId && quoted.get(r.replyToId)) || null,
      forwardedFrom: r.forwardedFrom as MemberId | null,
      forwardedFromName: r.forwardedName,
      deciderId: r.deciderId as MemberId | null,
      content: contents.get(r.id) ?? null,
      pageImages: pageImages.has(r.id) ? pageImages.get(r.id)! : [],
      story: stories.get(r.id) ?? null,
      linkPreview: (r.linkUrl !== null && r.deletedAt === null && links.get(r.linkUrl)) || null,
      mentions: r.mentions,
      stickers:
        r.deletedAt === null
          ? r.stickers.map(({ stickerId, start, end }) => ({ sticker: stickers.get(stickerId)!, start, end }))
          : [],
      reactions: byMessage.get(r.id) ?? [],
      replyCount: r.replyCount,
      lastReplyAt: r.lastReplyAt,
      threadTitle: r.threadTitle as Message["threadTitle"],
      tags: r.tags,
      channelId: r.channelId !== null && r.threadRootId === null ? (r.channelId as Message["channelId"]) : null,
      signature: null,
      views: null,
      threadClosedAt: r.threadClosedAt,
      threadClosedBy: r.threadClosedBy as MemberId | null,
      botTurnId: r.botTurnId as TurnId | null,
      ref: r.ref,
      streaming: r.streaming,
      editedAt: r.editedAt,
      deletedAt: r.deletedAt,
      createdAt: r.createdAt,
      pinnedAt: pins.get(r.id)?.pinnedAt ?? null,
      pinnedBy: (pins.get(r.id)?.pinnedBy ?? null) as MemberId | null,
    }))
    const decorated = rows.some((r) => r.channelId !== null)
      ? yield* decoratePosts(
          sql,
          wired,
          rows.map((r) => r.channelId),
          viewer,
        )
      : wired
    if (viewer === null) return decorated
    const shown = yield* withoutWithheld(
      sql,
      viewer,
      decorated,
      rows.map((r) => r.authorId),
    )
    return viewer.startsWith("p_") ? yield* withoutHidden(sql, viewer, shown) : shown
  })
