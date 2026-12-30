import {
  type ChannelId,
  contentSummary,
  type Content,
  type ConversationId,
  EARLIER_MESSAGES,
  type GroupId,
  type Media,
  type Message,
  NotFound,
  type PersonId,
  type Photo,
  type ReportedItem,
  type ReportTarget,
  type ReportWho,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { ChannelService } from "../channels/ChannelService.ts"
import { accessTo, accessToConversation, topicVisible } from "../channels/shared.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { loadContents, MEDIA_COLUMNS, type MediaRow, toMedia } from "../messages/content.ts"
import { notHidden } from "../messages/hides.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "../messages/rows.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { STORY_COLUMNS, storyShown, type StoryRow, storyVisible } from "../stories/visibility.ts"
import { asMember, dedupe, now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { requireShown } from "./withheld.ts"

/** What is reported, as the reporter sees it, and what only the server needs of it. */
export interface Reported {
  readonly item: ReportedItem
  readonly earlier: ReadonlyArray<ReportedItem>
  /** The person who answers for it; null: someone outside, or nobody any more. */
  readonly subjectId: string | null
  /** The account that wrote or made it. */
  readonly authorId: string | null
  readonly conversationId: string | null
  /** The Group whose moderators see it too. */
  readonly groupId: string | null
  /** Three reports hide it: a Channel's post or comment, or a Story. */
  readonly public: boolean
  /** The photo to copy: its store overwrites it. */
  readonly photo: Effect.Effect<Photo | null>
}

const gone = (target: ReportTarget) => new NotFound({ what: target.kind, id: target.id })

/** Everything a content message says, option by option. */
const wordsOf = (content: Content | null, body: string): string => {
  const said = (...lines: ReadonlyArray<string | null>) => [...lines, body].filter((l) => l).join("\n")
  switch (content?._tag) {
    case "poll":
      return said(content.poll.question, ...content.poll.options.map((o) => `• ${o.text}`))
    case "todo":
      return said(content.todo.title, ...content.todo.items.map((i) => `• ${i.text}`))
    case "location": {
      const { title, address, latitude, longitude } = content.location
      return said(title, address, `${latitude}, ${longitude}`)
    }
    case "contact":
      return said(content.contact.name, content.contact.phone, content.contact.email)
    default:
      return body
  }
}

/** Accounts, Channels and people outside, by id. */
export const whoAre = Effect.fnUntraced(function* (ids: ReadonlyArray<string | null>) {
  const sql = yield* SqlClient.SqlClient
  const wanted = dedupe(ids.filter((id): id is string => id !== null))
  if (wanted.length === 0) return new Map<string, ReportWho>()
  const rows = yield* sql<ReportWho>`
    SELECT id, display_name AS name, handle FROM accounts WHERE ${sql.in("id", wanted)}
    UNION ALL SELECT id, name, handle FROM channels WHERE ${sql.in("id", wanted)}
    UNION ALL SELECT id, name, NULL FROM outside_contacts WHERE ${sql.in("id", wanted)}`
  return new Map(rows.map((r) => [r.id, { id: r.id, name: r.name, handle: r.handle }]))
})

/** The person who answers for an account: a Bot's owner for a Bot. */
const answersFor = Effect.fnUntraced(function* (accountId: string) {
  if (accountId.startsWith("p_")) return accountId
  const sql = yield* SqlClient.SqlClient
  const [bot] = yield* sql<{ ownerId: string }>`SELECT owner_id FROM bots WHERE id = ${accountId}`
  return bot?.ownerId ?? null
})

const mediaByIds = Effect.fnUntraced(function* (ids: ReadonlyArray<string>) {
  if (ids.length === 0) return []
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql<MediaRow>`SELECT ${sql.unsafe(MEDIA_COLUMNS)} FROM media WHERE ${sql.in("id", ids)}`
  return ids.flatMap((id) => rows.filter((r) => r.id === id).map(toMedia))
})

const BLANK = {
  by: null,
  name: null,
  about: null,
  words: "",
  page: null,
  files: [],
  photo: false,
  place: null,
  at: null,
}
const NO_PHOTO = Effect.succeed(null)
const photoOr = <E, R>(photo: Effect.Effect<Photo, E, R>) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<R>()
    return photo.pipe(
      Effect.catchCause(() => NO_PHOTO),
      Effect.provide(services),
    )
  })

const placeOf = Effect.fnUntraced(function* (conversationId: string) {
  const sql = yield* SqlClient.SqlClient
  const [p] = yield* sql<{ groupName: string | null; roomName: string | null; channelName: string | null }>`
    SELECT g.name AS group_name, r.name AS room_name, ch.name AS channel_name
    FROM conversations c LEFT JOIN groups g ON g.id = c.group_id LEFT JOIN rooms r ON r.conversation_id = c.id
      LEFT JOIN channels ch ON ch.conversation_id = c.id
    WHERE c.id = ${conversationId}`
  return p?.channelName ?? (p?.groupName ? [p.groupName, p.roomName].filter((n) => n !== null).join(" · ") : null)
})

const messageCopy = Effect.fnUntraced(function* (me: PersonId, target: ReportTarget) {
  const sql = yield* SqlClient.SqlClient
  const conversations = yield* ConversationService
  const [row] = yield* sql<MessageRow>`
    SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.id = ${target.id}`
  if (!row) return yield* gone(target)
  const { conversation } = yield* conversations
    .require(row.conversationId as ConversationId, me)
    .pipe(Effect.catchTag("Forbidden", () => gone(target)))
  yield* requireShown(sql, row, me)
  if (row.deletedAt !== null || row.kind === "system") return yield* gone(target)
  const inChannel = conversation.kind === "channel"
  if (inChannel) {
    const access = yield* accessToConversation(sql, row.conversationId, me)
    const [root] = yield* sql<{ tags: ReadonlyArray<string> }>`
      SELECT tags FROM messages WHERE id = ${row.threadRootId ?? row.id}`
    if (!access?.canRead || !topicVisible(access, root?.tags[0] ?? null)) return yield* gone(target)
  }
  const comment = row.threadRootId !== null
  // Earlier Posts of a Channel aren't what somebody answered to: only a Comment has earlier ones.
  const before =
    inChannel && !comment
      ? []
      : yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m
          WHERE m.conversation_id = ${row.conversationId} AND m.seq < ${row.seq} AND m.deleted_at IS NULL
            AND m.kind IN ('text', 'bot-reply', 'bot-html') AND ${notHidden(sql, me)}
            AND ${
              comment
                ? sql`(m.thread_root_id = ${row.threadRootId} OR m.id = ${row.threadRootId})`
                : sql`(m.thread_root_id IS NULL OR m.also_sent_to_room)`
            }
          ORDER BY m.seq DESC LIMIT ${EARLIER_MESSAGES}`
  const all = yield* loadMessages(sql, [...[...before].reverse(), row], me)
  const names = yield* whoAre(all.map((m) => m.authorId))
  const place = yield* placeOf(row.conversationId)
  const copy = (m: Message, files: ReadonlyArray<Media>, words: string, page: string | null): ReportedItem => ({
    ...BLANK,
    kind: "message",
    id: m.id,
    by: names.get(m.authorId) ?? null,
    words,
    page,
    files,
    place,
    at: m.createdAt,
  })
  const message = all.at(-1)!
  const isPage = message.kind === "bot-html"
  const files = [
    ...(message.content?._tag === "media" ? message.content.items : []),
    ...(message.pageImages ?? []).map((i) => i.media),
    ...(yield* mediaByIds(dedupe(message.stickers.map((s) => s.sticker.mediaId)))),
  ]
  const contents = yield* loadContents(sql, [row], null)
  return {
    item: copy(
      message,
      [...new Map(files.map((f) => [f.id, f])).values()],
      isPage ? (message.ref ?? "") : wordsOf(contents.get(row.id) ?? null, message.body),
      isPage ? message.body : null,
    ),
    // As words only: a picture somebody didn't report isn't handed over.
    earlier: all.slice(0, -1).map((m) => {
      const said = m.kind === "bot-html" ? (m.ref ?? "") : m.content ? contentSummary(m.content, m.body) : m.body
      return copy(m, [], said, null)
    }),
    subjectId: yield* answersFor(row.authorId),
    authorId: row.authorId,
    conversationId: row.conversationId,
    groupId: conversation.groupId,
    public: inChannel,
    photo: NO_PHOTO,
  } satisfies Reported
})

const plain = { earlier: [], authorId: null, conversationId: null, groupId: null, public: false, photo: NO_PHOTO }

/** What `me` would report now; NotFound for what they can't see. */
export const copyOf = Effect.fn("reports.copyOf")(
  function* (me: PersonId, target: ReportTarget) {
    const sql = yield* SqlClient.SqlClient
    const { id, kind } = target
    switch (kind) {
      case "message":
        return yield* messageCopy(me, target)
      case "person":
      case "bot": {
        const [a] = yield* sql<{ name: string; handle: string; photo: boolean; websiteUrl: string | null }>`
          SELECT a.display_name AS name, a.handle, a.photo_updated_at IS NOT NULL AS photo, b.website_url
          FROM accounts a LEFT JOIN bots b ON b.id = a.id WHERE a.id = ${id} AND a.kind = ${kind} AND a.deleted_at IS NULL`
        if (!a) return yield* gone(target)
        const photo = yield* photoOr((yield* AccountPhotos).photo(me, asMember(id)))
        return {
          ...plain,
          item: {
            ...BLANK,
            kind,
            id,
            name: a.name,
            about: [`@${a.handle}`, a.websiteUrl].filter((x) => x).join("\n"),
            photo: a.photo && (yield* photo) !== null,
          },
          subjectId: yield* answersFor(id),
          authorId: id,
          photo,
        } satisfies Reported
      }
      case "group": {
        yield* (yield* GroupPermissions)
          .requireMember(id as GroupId, me)
          .pipe(Effect.catchTag("Forbidden", () => gone(target)))
        const [g] = yield* sql<{ name: string; ownerId: string }>`SELECT name, owner_id FROM groups WHERE id = ${id}`
        if (!g) return yield* gone(target)
        const photo = yield* photoOr((yield* GroupService).photo(me, id as GroupId))
        return {
          ...plain,
          item: { ...BLANK, kind, id, name: g.name, photo: (yield* photo) !== null },
          subjectId: g.ownerId,
          photo,
        } satisfies Reported
      }
      case "channel": {
        const access = yield* accessTo(sql, id, me)
        const [ch] = yield* sql<{ name: string; handle: string | null; about: string | null; ownerId: string | null }>`
          SELECT ch.name, ch.handle, ch.about,
            (SELECT member_id FROM channel_members cm WHERE cm.channel_id = ch.id AND cm.role = 'owner') AS owner_id
          FROM channels ch WHERE ch.id = ${id}`
        if (!access?.canRead || !ch) return yield* gone(target)
        const photo = yield* photoOr((yield* ChannelService).photo(me, id as ChannelId))
        return {
          ...plain,
          item: {
            ...BLANK,
            kind,
            id,
            name: ch.name,
            about: [ch.handle && `@${ch.handle}`, ch.about].filter((x) => x).join("\n"),
            photo: (yield* photo) !== null,
          },
          subjectId: ch.ownerId,
          photo,
        } satisfies Reported
      }
      case "story": {
        const workspace = yield* Workspace
        const [s] = yield* sql<StoryRow>`
          SELECT ${sql.unsafe(STORY_COLUMNS)} FROM stories s
          WHERE s.id = ${id} AND ${storyShown(sql, yield* now)} AND ${storyVisible(sql, me, workspace.groupShown)}`
        if (!s) return yield* gone(target)
        const [group] = yield* sql<{ name: string }>`
          SELECT name FROM groups WHERE id = ${s.ownerKind === "group" ? s.ownerId : null}`
        return {
          ...plain,
          item: {
            ...BLANK,
            kind,
            id,
            by: (yield* whoAre([s.authorId])).get(s.authorId) ?? null,
            words: [s.text, s.caption].filter((x) => x).join("\n"),
            files: yield* mediaByIds(s.mediaId === null ? [] : [s.mediaId]),
            place: group?.name ?? null,
            at: s.createdAt,
          },
          subjectId: s.authorId,
          authorId: s.authorId,
          public: true,
        } satisfies Reported
      }
      case "sticker": {
        const [k] = yield* sql<{
          name: string
          tags: ReadonlyArray<string>
          mediaId: string
          soundMediaId: string | null
          pack: string
          ownerId: string | null
          createdAt: number
        }>`
          SELECT s.name, s.tags, s.media_id, s.sound_media_id, p.name AS pack, s.created_at,
            COALESCE(p.owner_id, (SELECT owner_id FROM groups g WHERE g.id = p.group_id)) AS owner_id
          FROM stickers s JOIN sticker_packs p ON p.id = s.pack_id
          WHERE s.id = ${id} AND NOT EXISTS (SELECT 1 FROM withheld wh WHERE wh.item_id = s.id)`
        if (!k) return yield* gone(target)
        return {
          ...plain,
          item: {
            ...BLANK,
            kind,
            id,
            name: k.name,
            words: k.tags.join(" "),
            files: yield* mediaByIds([k.mediaId, ...(k.soundMediaId ? [k.soundMediaId] : [])]),
            place: k.pack,
            at: k.createdAt,
          },
          subjectId: k.ownerId,
          authorId: k.ownerId,
        } satisfies Reported
      }
    }
  },
  Effect.catchTag("SqlError", Effect.die),
)

/** A few words of the item, for a list and for the person it is about. */
export const excerptOf = (item: ReportedItem): string => {
  const words = (item.name ?? item.words).replace(/\s+/g, " ").trim()
  const chars = [...words]
  return chars.length <= 100 ? words : `${chars.slice(0, 99).join("")}…`
}
