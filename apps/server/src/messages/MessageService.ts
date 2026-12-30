import {
  AgainstRules,
  contentWords,
  findGroupMentionTokens,
  findLinks,
  findMentionTokens,
  type LinkChoice,
  type LocalId as LocalIdSchema,
  Forbidden,
  Invalid,
  levelAtLeast,
  MAX_POST_TAGS,
  NotFound,
  RateLimited,
  RECEIPT_TIMES_MS,
  type BotId,
  type ConnectionKind,
  GROUP_EVENT_REF,
  type ConversationId,
  type PermissionSet,
  type MemberId,
  type Mention,
  type Message,
  type MessageId,
  type MessageReceipt,
  type MessageVisibility,
  type NewContent,
  type NewPost,
  type PersonId,
  type RoomId,
  keepStickers,
  known,
  type SharedKind,
  type MediaId,
  searchText,
  type StickerId,
  type StickerSpan,
  type TurnId,
} from "@nawah/contracts"
import { Context, Effect, Layer, Ref } from "effect"
import { SqlClient } from "effect/sql"
import { accessToConversation, topicFilter, topicVisible, type Access } from "../channels/shared.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { refusedBots } from "../consent/mayRead.ts"
import { acceptedFirst, ConversationService, MEMBER_CAP } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { MAX_GUESTS } from "../bots/guest.ts"
import { InboxService, type NewInboxItem } from "../inbox/InboxService.ts"
import { Privacy } from "../permissions/Privacy.ts"
import { BotAccess } from "../permissions/BotAccess.ts"
import { GroupPermissions, inRoom, requireFlag } from "../permissions/GroupPermissions.ts"
import { asMember, asPerson, dedupe, newId, nonEmpty, now } from "../util.ts"
import { MediaService } from "../media/MediaService.ts"
import { PushQueue } from "../push/PushQueue.ts"
import { fetchPageFiles, fetchPageImages, pageFileUrls, pageImageUrls } from "../media/pageImages.ts"
import { dropMessageFiles, heldMedia, holdMedia, trashUnusedMedia } from "../media/trash.ts"
import { onlyEvidence } from "../reports/files.ts"
import { requireShown } from "../reports/withheld.ts"
import { LinkPreviews } from "../links/LinkPreviews.ts"
import { WordFilter } from "../safety/WordFilter.ts"
import { checkSpans, NOT_VISIBLE, visibleStickers } from "../stickers/shared.ts"
import { albumFault, contentFault, contentSummary, MEDIA_COLUMNS, type MediaRow, storedSummary } from "./content.ts"
import { bodyMatches } from "./bodyMatches.ts"
import { dropPins } from "./pins.ts"
import { notHidden, tombstone } from "./hides.ts"
import { threadMutedUntil, threadMutes } from "./threadMutes.ts"
import { publishInConversation } from "./publish.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "./rows.ts"

type LocalId = typeof LocalIdSchema.Type

/** What a page uses from other sites. */
interface PageParts {
  readonly images: ReturnType<typeof pageImageUrls>
  readonly files: ReturnType<typeof pageFileUrls>
}

export const RATE_LIMIT = { messages: 20, windowMs: 10_000 }
const MAX_REACTION_KINDS = 20
const MAX_THREAD_TITLE = 120
/** What a person (or a Bot) says: gated by the room's permissions. Steps, approval cards and notices are the server's own. */
const SPEECH_KINDS = new Set(["text", "bot-reply", "bot-html"])
/** Kinds that preview a link: what people and Bots write, never pages, steps, cards or notices. */
const PREVIEWED_KINDS = new Set(["text", "bot-reply"])

/** The list of `messages.shared` a message's files are in; an album holds one group of kinds (`albumFault`). */
const mediaKindOf = (kind: MediaRow["kind"] | undefined): Exclude<SharedKind, "links"> | null =>
  kind === undefined ? null : kind === "voice" ? "voice" : kind === "image" || kind === "video" ? "photos" : "files"

/** Sliding window: keeps the timestamps inside the window, then says whether one more fits. */
export const rateCheck = (stamps: ReadonlyArray<number>, t: number) => {
  const recent = stamps.filter((s) => t - s < RATE_LIMIT.windowMs)
  return recent.length >= RATE_LIMIT.messages
    ? ({ ok: false, stamps: recent, retryAfterMs: RATE_LIMIT.windowMs - (t - recent[0]!) } as const)
    : ({ ok: true, stamps: [...recent, t] } as const)
}

export interface SendInput {
  readonly conversationId: ConversationId
  readonly authorId: string
  readonly body: string
  /** Stickers over their fallback emoji in `body`. Checked against the sender, except on a `forward` copy. */
  readonly stickers?: ReadonlyArray<StickerSpan>
  /** Media, location, contact, poll or to-do list; `body` is then its caption. */
  readonly content?: NewContent | null
  /** Idempotency key: a resend returns the first message. */
  readonly clientId: string | null
  readonly threadRootId: MessageId | null
  readonly alsoSentToRoom: boolean
  /** A forum Post's title and tags: required on a person's root message in a forum room, Invalid anywhere else. */
  readonly post?: NewPost | null
  /** A channel post's topic (one of the channel's topic ids): Invalid anywhere else. */
  readonly topicId?: string | null
  /** Quotes this message: same conversation and flow, not deleted. */
  readonly replyToId?: MessageId | null
  /** Bot logic (round 2) sets these; people always send plain "text". */
  readonly kind?: Message["kind"]
  readonly botTurnId?: TurnId | null
  readonly ref?: string | null
  /** A Bot reply that is still being written. */
  readonly streaming?: boolean
  /** Set by `forward`: the original author shown as "Forwarded from …". */
  readonly forwardedFrom?: MemberId | null
  /** Set by `forward` when the original author's "Forwards" privacy hid the link: the name shown with no link. */
  readonly forwardedName?: string | null
  /** The person behind `forwardedName`, never sent: with their account goes the name. */
  readonly forwardedPerson?: string | null
  /** Set only on an `approval` card: who decides it. */
  readonly deciderId?: MemberId | null
  /** A `forward` copy: the rate is checked once for all copies, and it mentions no one (Telegram: copies notify nobody). */
  readonly forwarded?: boolean
  /** Internal, set only by the Bot entity for a guest turn: the Bot isn't a participant, so the membership check is skipped. */
  readonly guest?: boolean
  /**
   * Internal, set only by `StoryService`: the message replies (or, with `reaction`, reacts) to this story. It is the
   * one way to send an empty body: a reaction has no text.
   */
  readonly story?: { readonly storyId: string; readonly reaction: string | null } | null
  /** The link to preview; absent previews the body's first link, null none. */
  readonly linkPreview?: LinkChoice
  /** Internal, set only by the Bot entity: the Bot whose @mention woke this reply (a team handoff). */
  readonly askedBy?: BotId | null
  /** "internal": a note for the room's members, never sent through a Connection. Only in a room with one. */
  readonly visibility?: MessageVisibility
  /** The Connection kind an outside message came in through. */
  readonly via?: ConnectionKind | null
  /**
   * Internal, set only by `OutsideInbox`: the author is an outside person (`x_…`) writing through a Connection. They
   * aren't a participant and have no roles: the Connection is what lets them in.
   */
  readonly outside?: boolean
}

export class MessageService extends Context.Service<
  MessageService,
  {
    send(input: SendInput): Effect.Effect<Message, NotFound | Forbidden | Invalid | RateLimited | AgainstRules>
    /**
     * Copies messages into the target's main flow as normal sends (Telegram's Forward). All sources are checked
     * before the first copy; copy i uses the clientId `<clientId>:<i>`, so a resend returns the first copies.
     */
    forward(
      me: PersonId,
      messageIds: ReadonlyArray<MessageId>,
      toConversationId: ConversationId,
      hideSender: boolean,
      clientId: string,
    ): Effect.Effect<Array<Message>, NotFound | Forbidden | Invalid | RateLimited | AgainstRules>
    /** Without `stickers` (an older client), the ones whose emoji is surely still there stay. */
    edit(
      actor: PersonId,
      messageId: MessageId,
      body: string,
      stickers?: ReadonlyArray<StickerSpan>,
    ): Effect.Effect<Message, NotFound | Forbidden | Invalid | AgainstRules>
    /** Sets my votes in a poll (`[]` takes them back); pushes the message to its participants. */
    vote(
      actor: PersonId | MemberId,
      messageId: MessageId,
      optionIds: ReadonlyArray<LocalId>,
    ): Effect.Effect<Message, NotFound | Invalid>
    /** The poll's author stops it for good. */
    closePoll(actor: PersonId | MemberId, messageId: MessageId): Effect.Effect<Message, NotFound | Forbidden | Invalid>
    /** Marks a to-do item done or not: the author, or anyone when the list lets others. */
    mark(
      actor: PersonId | MemberId,
      messageId: MessageId,
      itemId: LocalId,
      done: boolean,
    ): Effect.Effect<Message, NotFound | Forbidden | Invalid>
    /** Deletes a message whatever its place says about who may: for a decision about a report. Gone already is fine. */
    removeReported(messageId: MessageId): Effect.Effect<void>
    delete(actor: PersonId, messageId: MessageId): Effect.Effect<void, NotFound | Forbidden>
    /** Takes one item out of the author's album; the last one deletes the message. */
    deleteItem(
      actor: PersonId,
      messageId: MessageId,
      mediaId: MediaId,
    ): Effect.Effect<Message, NotFound | Forbidden | Invalid>
    react(
      actor: PersonId,
      messageId: MessageId,
      emoji: string,
      on: boolean,
      /** A sticker reaction, a kind of its own; its fallback is stored, not `emoji`. */
      stickerId?: StickerId | null,
    ): Effect.Effect<Message, NotFound | Forbidden | Invalid>
    /** A member names a thread (null clears the name); the root is republished. */
    rename(
      actor: PersonId,
      rootId: MessageId,
      title: string | null,
    ): Effect.Effect<Message, NotFound | Forbidden | Invalid | AgainstRules>
    /** T3 Code's generated title, unless a member named the thread. */
    setThreadTitleFromT3(rootId: MessageId, title: string): Effect.Effect<void>
    list(
      me: PersonId,
      conversationId: ConversationId,
      beforeSeq: number | null,
      limit: number,
    ): Effect.Effect<Array<Message>, NotFound | Forbidden>
    /** The conversation's photos, files, links or voice messages, Thread replies too, newest first. Who may `list` may ask. */
    shared(
      me: PersonId,
      conversationId: ConversationId,
      kind: SharedKind,
      beforeSeq: number | null,
      limit: number,
    ): Effect.Effect<Array<Message>, NotFound | Forbidden>
    /** Text search in one conversation I'm in: main flow and thread replies, not deleted, newest first. */
    search(
      me: PersonId,
      conversationId: ConversationId,
      query: string,
      limit: number,
    ): Effect.Effect<Array<Message>, NotFound | Forbidden | Invalid>
    thread(
      me: PersonId,
      rootId: MessageId,
      beforeSeq: number | null,
      limit: number,
    ): Effect.Effect<
      { root: Message; replies: Array<Message>; subscribed: boolean; mutedUntil: number | null },
      NotFound | Forbidden | Invalid
    >
    /** Who has the author's message and since when. Author only. */
    receipts(actor: PersonId, messageId: MessageId): Effect.Effect<Array<MessageReceipt>, NotFound | Forbidden>
    /** Where a message lives, so the RPC layer can address its Conversation entity. */
    conversationOf(messageId: MessageId): Effect.Effect<ConversationId, NotFound>
    /** Replaces the body of a Bot message (a streaming reply, an approval card) and tells the conversation. */
    setBody(
      messageId: MessageId,
      body: string,
      streaming: boolean,
      /** The end of a reply that notifies nobody: someone stopped it, or it was interrupted. */
      quiet?: boolean,
    ): Effect.Effect<void>
    /** Takes a message's link preview away for good (its author only). */
    removeLinkPreview(actor: PersonId, messageId: MessageId): Effect.Effect<Message, NotFound | Forbidden | Invalid>
    /** Tells the conversation a message changed after a direct write (its owner, its `via`); answers it as stored. */
    republish(messageId: MessageId): Effect.Effect<Message, NotFound>
  }
>()("@nawah/server/messages/MessageService") {
  static readonly layer = Layer.effect(
    MessageService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const conversations = yield* ConversationService
      const events = yield* LiveEvents
      const mediaService = yield* MediaService
      const channels = yield* ChannelService
      const inbox = yield* InboxService
      const permissions = yield* GroupPermissions
      const privacy = yield* Privacy
      const botAccess = yield* BotAccess
      const linkPreviews = yield* LinkPreviews
      const filter = yield* WordFilter
      const pushQueue = yield* PushQueue
      const scope = yield* Effect.scope
      const windows = yield* Ref.make(new Map<string, Array<number>>())

      const checkRate = Effect.fnUntraced(function* (key: string) {
        const t = yield* now
        const result = yield* Ref.modify(windows, (m) => {
          const r = rateCheck(m.get(key) ?? [], t)
          const next = new Map(m)
          if (r.stamps.length === 0) next.delete(key)
          else next.set(key, [...r.stamps])
          return [r, next] as const
        })
        if (!result.ok) return yield* new RateLimited({ retryAfterMs: result.retryAfterMs })
      })

      const byId = (id: string) =>
        sql<MessageRow>`SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.id = ${id}`.pipe(
          Effect.flatMap(([row]) => (row ? Effect.succeed(row) : Effect.fail(new NotFound({ what: "message", id })))),
        )

      /** One message as `viewer` reads it; without one, a poll has no `mine` (what `publishMessage` fills in per person). */
      const view = Effect.fnUntraced(function* (id: string, viewer: string | null = null) {
        const row = yield* byId(id)
        return (yield* loadMessages(sql, [row], viewer))[0]!
      })

      /**
       * `@handle` tokens that name a participant of the conversation (person or Bot), or, in a chat or room, a
       * Bot that is not one but lets the author summon it as a guest (the first MAX_GUESTS handles of the text).
       */
      const resolveMentions = Effect.fnUntraced(function* (
        conversationId: ConversationId,
        authorId: string,
        body: string,
        /** Without `UseBots` in the room, a Bot's name stays plain text: it starts no turn. */
        useBots: boolean,
      ) {
        const tokens = findMentionTokens(body)
        if (tokens.length === 0) return [] as Array<Mention>
        const handles = dedupe(tokens.map((t) => t.handle))
        const rows = yield* sql<{ memberId: string; handle: string }>`
          SELECT p.member_id, a.handle
          FROM participants p JOIN accounts a ON a.id = p.member_id
          WHERE p.conversation_id = ${conversationId} AND a.handle IN ${sql.in(handles)}`
        const byHandle = new Map(rows.map((r) => [r.handle, r.memberId as MemberId]))
        const strangers = handles.filter((h) => !byHandle.has(h))
        if (strangers.length > 0 && authorId.startsWith("p_") && useBots) {
          const candidates = yield* sql<{ memberId: string; handle: string }>`
            SELECT b.id AS member_id, a.handle FROM bots b JOIN accounts a ON a.id = b.id
            JOIN conversations c ON c.id = ${conversationId} AND c.kind IN ('chat', 'room')
            WHERE a.handle IN ${sql.in(strangers)}`
          // The Bot's own rule for guests decides, with grants and blocks (BotAccess): a level of at least `user`.
          const guests: Array<{ memberId: string; handle: string }> = []
          for (const c of candidates) {
            const level = yield* botAccess.levelOf(c.memberId as BotId, authorId, "guest", null)
            if (levelAtLeast(level, "user")) guests.push(c)
          }
          const allowed = new Map(guests.map((g) => [g.handle, g.memberId as MemberId]))
          let taken = 0
          for (const h of strangers) {
            const id = allowed.get(h)
            if (id && taken++ < MAX_GUESTS) byHandle.set(h, id)
          }
        }
        return tokens.flatMap((t) => {
          const memberId = byHandle.get(t.handle)
          return memberId && (useBots || !memberId.startsWith("b_")) ? [{ memberId, start: t.start, end: t.end }] : []
        })
      })

      /**
       * The people `@everyone`, `@room` (online ones) and `@<role name>` notify: participants of the room, never the
       * author or a Bot. `@everyone` and `@room` need `MentionEveryone`; a role needs to be mentionable or the same flag.
       * These start no Bot turn: they are never in a message's `mentions`.
       */
      const resolveGroupMentions = Effect.fnUntraced(function* (
        conversationId: ConversationId,
        roomId: string,
        authorId: string,
        body: string,
        canEveryone: boolean,
      ) {
        if (!body.includes("@")) return [] as Array<string>
        const roles = yield* sql<{ id: string; name: string; mentionable: boolean }>`
          SELECT r.id, r.name, r.mentionable FROM group_roles r
          WHERE r.group_id = (SELECT group_id FROM rooms WHERE id = ${roomId}) AND NOT r.everyone`
        const tokens = findGroupMentionTokens(
          body,
          roles.map((r) => r.name),
        )
        if (tokens.length === 0) return []
        const out = new Set<string>()
        const people = (rows: ReadonlyArray<{ memberId: string }>) => {
          for (const r of rows) out.add(r.memberId)
        }
        if (canEveryone && tokens.some((t) => t.kind === "everyone"))
          people(
            yield* sql<{ memberId: string }>`
            SELECT member_id FROM participants WHERE conversation_id = ${conversationId} AND member_id LIKE 'p\\_%'`,
          )
        else if (canEveryone && tokens.some((t) => t.kind === "room"))
          people(
            yield* sql<{ memberId: string }>`
            SELECT p.member_id FROM participants p JOIN person_status ps ON ps.person_id = p.member_id
            WHERE p.conversation_id = ${conversationId} AND p.member_id LIKE 'p\\_%' AND ps.presence <> 'offline'`,
          )
        const named = new Set(tokens.flatMap((t) => (t.kind === "role" ? [t.roleName!.toLowerCase()] : [])))
        const wanted = roles.filter((r) => named.has(r.name.toLowerCase()) && (r.mentionable || canEveryone))
        if (wanted.length > 0)
          people(
            yield* sql<{ memberId: string }>`
            SELECT DISTINCT p.member_id FROM participants p
            JOIN group_member_roles mr ON mr.member_id = p.member_id
            WHERE p.conversation_id = ${conversationId} AND p.member_id LIKE 'p\\_%'
              AND ${sql.in(
                "mr.role_id",
                wanted.map((r) => r.id),
              )}`,
          )
        out.delete(authorId)
        return [...out]
      })

      const publishMessage = Effect.fnUntraced(function* (conversationId: ConversationId, message: Message) {
        yield* publishInConversation(
          sql,
          events,
          conversationId,
          conversations.participantPersons(conversationId),
          message,
        )
      })

      /** Replies that quote `id` show its current text: republish them after an edit or delete. */
      const publishQuoting = Effect.fnUntraced(function* (conversationId: ConversationId, id: MessageId) {
        const rows = yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.reply_to_id = ${id}`.pipe(Effect.orDie)
        for (const m of yield* loadMessages(sql, rows).pipe(Effect.orDie)) yield* publishMessage(conversationId, m)
      })

      /**
       * Fetches the page `messageId` previews when it isn't kept yet, then tells the conversation; in the background,
       * so sending never waits on another site. A kept preview is already on the message.
       */
      const fillPreview = (memberId: string, messageId: MessageId, url: string | null) =>
        url === null
          ? Effect.void
          : linkPreviews.cached(url).pipe(
              Effect.flatMap((kept) =>
                kept !== undefined
                  ? Effect.void
                  : linkPreviews.preview(memberId, url).pipe(
                      Effect.flatMap((found) =>
                        found === null
                          ? Effect.void
                          : view(messageId).pipe(Effect.flatMap((m) => publishMessage(m.conversationId, m))),
                      ),
                      Effect.ignoreCause,
                      Effect.forkIn(scope),
                      Effect.asVoid,
                    ),
              ),
            )

      /**
       * Fetches a new page's remote images and library files, puts them on the message and tells the conversation. In the
       * background, like a link preview: the page keeps its place in the flow, and the Bot's text, steps and Stop never wait on another
       * site. Until then the page reads `pageImages: null`; a fetch that finds nothing ends it with an empty list.
       */
      const fillPageImages = Effect.fnUntraced(
        function* (authorId: string, messageId: MessageId, from: PageParts) {
          const [files, found] = yield* Effect.all(
            [fetchPageFiles(mediaService, authorId, from.files), fetchPageImages(mediaService, authorId, from.images)],
            { concurrency: 2 },
          )
          yield* sql.withTransaction(
            Effect.gen(function* () {
              // The message before its files, as every delete locks them.
              const there = yield* sql`
                SELECT 1 FROM messages WHERE id = ${messageId} AND deleted_at IS NULL FOR UPDATE`
              if (there.length === 0) return
              // Held until they hang on the message. One the sweep took since it came from the cache is left out.
              const held = yield* heldMedia([...files, ...found].map((i) => i.mediaId))
              const images = [...files, ...found].filter((i) => held.has(i.mediaId))
              yield* sql`UPDATE messages SET page_images = ${JSON.stringify(images)}::jsonb WHERE id = ${messageId}`
              if (images.length === 0) return
              // What lets `MediaService.open` serve them, to exactly the people who can read the message.
              yield* sql`INSERT INTO message_media ${sql.insert(images.map((i) => ({ message_id: messageId, media_id: i.mediaId })) as never)}
                         ON CONFLICT DO NOTHING`
            }).pipe(Effect.provideService(SqlClient.SqlClient, sql)),
          )
          const message = yield* view(messageId)
          if (message.deletedAt === null) yield* publishMessage(message.conversationId, message)
        },
        (effect, _authorId, messageId) =>
          effect.pipe(
            Effect.catchCause((cause) => Effect.logWarning(`images of page ${messageId} failed`, cause)),
            Effect.forkIn(scope),
            Effect.asVoid,
          ),
      )

      /** The link a new message previews: the chosen one (it must be in the body), else the body's first. */
      const chooseLink = (input: SendInput) => {
        if (!PREVIEWED_KINDS.has(input.kind ?? "text") || input.linkPreview === null) return Effect.succeed(null)
        const links = findLinks(input.body)
        if (input.linkPreview === undefined) return Effect.succeed(links[0] ?? null)
        return links.includes(input.linkPreview.url)
          ? Effect.succeed(input.linkPreview.url)
          : Effect.fail(new Invalid({ message: "The previewed link isn't in the message" }))
      }

      const findDup = (conversationId: ConversationId, authorId: string, clientId: string) =>
        sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m
          WHERE m.conversation_id = ${conversationId} AND m.author_id = ${authorId} AND m.client_id = ${clientId}`.pipe(
          Effect.flatMap(([dup]) =>
            dup ? loadMessages(sql, [dup], authorId).pipe(Effect.map((r) => r[0]!)) : Effect.succeed(null),
          ),
          Effect.orDie,
        )

      /**
       * The content to store, checked: null for plain text (Invalid when there is no text either). Uploaded media must be
       * the author's own (a forward copies another's, which the forwarder could already see) and the album must make sense.
       */
      const resolveContent = Effect.fnUntraced(function* (input: SendInput) {
        const content = input.content ?? null
        if (content === null) {
          if (input.body === "" && (input.kind ?? "text") === "text" && !(input.story?.reaction != null))
            return yield* new Invalid({ message: "A message needs text or content" })
          return null
        }
        const fault = contentFault(content)
        if (fault) return yield* new Invalid({ message: fault })
        if (content._tag !== "media")
          return {
            stored: content,
            mediaKind: null,
            mediaIds: [] as Array<string>,
            preview: storedSummary(content, [], input.body),
          }
        // A remote image is fetched now (once per URL a day) and kept; viewers never contact its source.
        const ids = yield* Effect.forEach(content.items, (i) =>
          i._tag === "upload"
            ? Effect.succeed(i.mediaId as string)
            : Effect.map(mediaService.fromUrl(input.authorId, i.url), (m) => m.id),
        )
        if (new Set(ids).size !== ids.length)
          return yield* new Invalid({ message: "The same file is in the album twice" })
        const uploaded = new Set(content.items.flatMap((i) => (i._tag === "upload" ? [i.mediaId as string] : [])))
        const rows = yield* sql<MediaRow & { uploaderId: string }>`
          SELECT uploader_id, ${sql.unsafe(MEDIA_COLUMNS)} FROM media m
          WHERE ${sql.in("id", ids)} AND NOT ${onlyEvidence(sql)}`.pipe(Effect.orDie)
        const byMedia = new Map(rows.map((r) => [r.id, r]))
        for (const id of ids) {
          const m = byMedia.get(id)
          if (!m || (uploaded.has(id) && m.uploaderId !== input.authorId && !input.forwarded))
            return yield* new NotFound({ what: "media", id })
        }
        const albumProblem = albumFault(ids.map((id) => byMedia.get(id)!.kind))
        if (albumProblem) return yield* new Invalid({ message: albumProblem })
        const stored: NewContent = {
          _tag: "media",
          items: ids.map((mediaId) => ({ _tag: "upload", mediaId }) as never),
        }
        return {
          stored,
          mediaKind: mediaKindOf(byMedia.get(ids[0]!)?.kind),
          mediaIds: ids,
          preview: storedSummary(stored, rows, input.body),
        }
      })

      /**
       * What `memberId` may do in the room of this conversation; null in a Chat or a Bot Chat (they have no roles) and
       * for what the server writes (steps, approval cards, notices), which no permission gates.
       */
      const roomPermissions = Effect.fnUntraced(function* (roomId: string | null, memberId: string, kind: string) {
        if (roomId === null || !SPEECH_KINDS.has(kind)) return null
        return yield* permissions.forRoom(roomId as RoomId, memberId)
      })

      /**
       * The Post to store (tag ids deduped): required for a person's root text message in a forum room, Invalid
       * anywhere else, and `alsoSentToRoom` makes no sense in a forum (its main flow is its Posts).
       */
      const resolvePost = Effect.fnUntraced(function* (input: SendInput, roomId: string | null, isPerson: boolean) {
        const asked = input.post ?? null
        const [room] =
          roomId === null
            ? []
            : yield* sql<{ kind: string; tags: ReadonlyArray<{ id: string }> }>`
                SELECT kind, tags FROM rooms WHERE id = ${roomId}`.pipe(Effect.orDie)
        const forum = room?.kind === "forum"
        const isRoot = input.threadRootId === null
        if (forum && input.alsoSentToRoom)
          return yield* new Invalid({ message: "A forum room has no main flow to send to" })
        if (asked !== null) {
          if (!forum || !isRoot) return yield* new Invalid({ message: "Only a root message in a forum room is a Post" })
        } else if (forum && isRoot && isPerson && (input.kind ?? "text") === "text") {
          return yield* new Invalid({ message: "Start a post with a title" })
        }
        if (asked === null) return null
        const tagIds = dedupe(asked.tagIds)
        const known = new Set(room!.tags.map((t) => t.id))
        if (tagIds.length > MAX_POST_TAGS || !tagIds.every((id) => known.has(id)))
          return yield* new Invalid({ message: "Pick tags from this room's tags" })
        return { title: asked.title, tagIds }
      })

      /**
       * A channel's posting rules: only its admins post (the root messages); comments are thread replies, open to
       * subscribers and members of linked Groups while comments are on. Returns the topic tags of a post.
       */
      const channelRules = Effect.fnUntraced(function* (input: SendInput, channelId: string) {
        const access = yield* accessToConversation(sql, input.conversationId, input.authorId).pipe(Effect.orDie)
        if (!access?.canRead) return yield* new Forbidden({ message: "Not a member of this conversation" })
        const speaks = SPEECH_KINDS.has(input.kind ?? "text")
        if (input.alsoSentToRoom)
          return yield* new Invalid({ message: "A channel has no main flow to send comments to" })
        if (input.threadRootId === null) {
          if (speaks && !access.admin) return yield* new Forbidden({ message: "Only the channel's admins can post" })
          const asked = input.topicId ?? null
          if (asked === null) return [] as Array<string>
          const [ch] = yield* sql<{ topics: ReadonlyArray<{ id: string }> }>`
            SELECT topics FROM channels WHERE id = ${channelId}`.pipe(Effect.orDie)
          if (!ch?.topics.some((t) => t.id === asked))
            return yield* new Invalid({ message: "Pick one of the channel's topics" })
          return [asked]
        }
        if (input.topicId != null) return yield* new Invalid({ message: "Only a post has a topic" })
        if (speaks) {
          if (!access.comments && !access.admin) return yield* new Forbidden({ message: "Comments are off" })
          if (!access.canComment) return yield* new Forbidden({ message: "Subscribe to comment" })
          // Through a link that shows only some topics, a member comments on those posts alone.
          if (!access.admin && access.role === null) {
            const [root] = yield* sql<{ tags: ReadonlyArray<string> }>`
              SELECT tags FROM messages WHERE id = ${input.threadRootId}`.pipe(Effect.orDie)
            if (root && !topicVisible(access, root.tags[0] ?? null))
              return yield* new NotFound({ what: "message", id: input.threadRootId })
          }
          // Someone who comments from a link or a public channel gets a read mark of their own (never a subscription).
          yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES (${input.conversationId}, ${input.authorId})
                     ON CONFLICT DO NOTHING`.pipe(Effect.orDie)
        }
        return [] as Array<string>
      })

      const send = Effect.fn("MessageService.send")(function* (input: SendInput) {
        const ctx =
          input.guest || input.outside ? null : yield* conversations.require(input.conversationId, input.authorId)
        const inChannel = ctx?.conversation.kind === "channel"
        if (!inChannel && input.topicId != null)
          return yield* new Invalid({ message: "Only a channel post has a topic" })
        const channelTags = inChannel ? yield* channelRules(input, ctx!.conversation.channelId!) : []
        const isPerson = input.authorId.startsWith("p_")
        const perms = yield* roomPermissions(ctx?.conversation.roomId ?? null, input.authorId, input.kind ?? "text")
        if (perms !== null) {
          const inThread = input.threadRootId !== null
          if (!inThread || input.alsoSentToRoom) yield* requireFlag(perms, "SendMessages")
          if (inThread) yield* requireFlag(perms, "SendInThreads")
          const tag = input.content?._tag
          if (tag === "media") yield* requireFlag(perms, "AttachMedia")
          if (tag === "poll" || tag === "todo") yield* requireFlag(perms, "CreatePolls")
        }

        // A block ends sending in a Chat, both ways, without saying why.
        if (
          isPerson &&
          ctx?.conversation.kind === "chat" &&
          (yield* privacy.blockedInChat(input.conversationId, input.authorId))
        )
          return yield* new Forbidden({ message: "You can't message this person" })

        const visibility = input.visibility ?? "all"
        if (visibility === "internal") {
          // An internal note only means something where something could go out.
          const [hasConnection] = input.outside
            ? []
            : yield* sql`
                SELECT 1 FROM connections c JOIN rooms r ON r.id = c.room_id
                WHERE r.conversation_id = ${input.conversationId} LIMIT 1`.pipe(Effect.orDie)
          if (!hasConnection)
            return yield* new Invalid({ message: "Internal notes are only for rooms with a Connection" })
        }

        // A resend of a message already stored is not a new message: it doesn't count against the rate.
        if (input.clientId !== null) {
          const dup = yield* findDup(input.conversationId, input.authorId, input.clientId)
          if (dup) return dup
        }
        // A Chat request: one message, still by the rule of "Who can message me"; an answer accepts it.
        const request = isPerson ? (ctx?.conversation.request ?? null) : null
        const asking = request?.from === input.authorId
        if (asking) {
          if (request!.sent) return yield* new Forbidden(known("chat-request-waiting"))
          if (!(yield* privacy.canSee(input.authorId, request!.to, "messages")))
            return yield* new Forbidden({ message: "You can't message this person" })
        }
        // A forum room's root message is a Post. Checked after the resend lookup: a resend returns the first Post even if its tags are gone.
        // An outside person has no membership to read the room from: it is the conversation's.
        const roomId = ctx
          ? ctx.conversation.roomId
          : input.outside
            ? ((yield* sql<{ id: string }>`SELECT id FROM rooms WHERE conversation_id = ${input.conversationId}`.pipe(
                Effect.orDie,
              ))[0]?.id ?? null)
            : null
        const post = yield* resolvePost(input, roomId, isPerson)
        const linkUrl = yield* chooseLink(input)
        // Before resolving content: a refused send must not make remote fetches.
        if (isPerson && !input.forwarded) yield* checkRate(`${input.conversationId}:${input.authorId}`)
        /** The Bots this is written to that the author hasn't allowed to read them. */
        const notAllowed = (mentions: ReadonlyArray<Mention>) => {
          const conversation = ctx?.conversation
          const addressed = [
            ...(conversation?.kind === "bot-chat" && conversation.botId ? [conversation.botId as string] : []),
            ...mentions.map((m) => m.memberId as string).filter((m) => m.startsWith("b_")),
          ]
          return isPerson ? refusedBots(sql, addressed, input.authorId, input.conversationId) : Effect.succeed([])
        }
        // Posts and comments are public; Chats and Rooms are never looked at. After the rate check, which bounds guessing.
        if (
          inChannel &&
          SPEECH_KINDS.has(input.kind ?? "text") &&
          (yield* filter.breaks([
            input.body,
            input.kind === "bot-html" ? input.ref : null,
            ...contentWords(input.content),
          ]))
        ) {
          // The question about a Bot comes before the words, as it does for a comment that breaks no rule (below).
          const mentions =
            input.kind === "bot-html" || input.forwarded
              ? []
              : yield* resolveMentions(input.conversationId, input.authorId, input.body, true).pipe(Effect.orDie)
          if ((yield* notAllowed(mentions)).length > 0) return yield* new Forbidden(known("bot-consent"))
          return yield* new AgainstRules()
        }
        // After the rate check, which also bounds guessing at sticker ids. A copy keeps what its reader already saw.
        const stickers = input.forwarded
          ? (input.stickers ?? [])
          : yield* checkSpans(sql, input.authorId, input.body, input.stickers ?? [])
        const rich = yield* resolveContent(input)

        let rootAuthor: string | null = null
        let threadStarts = false
        if (input.threadRootId !== null) {
          const [root] = yield* sql<{
            conversationId: string
            threadRootId: string | null
            authorId: string
            deletedAt: number | null
            lastReplyAt: number | null
            notice: boolean
          }>`
            SELECT conversation_id, thread_root_id, author_id, deleted_at, last_reply_at,
                   (kind = 'system' AND ref = ${GROUP_EVENT_REF}) AS notice
            FROM messages WHERE id = ${input.threadRootId}`.pipe(Effect.orDie)
          if (!root || root.conversationId !== input.conversationId)
            return yield* new NotFound({ what: "message", id: input.threadRootId })
          if (root.threadRootId !== null) return yield* new Invalid({ message: "Threads can't be nested" })
          if (root.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
          if (root.notice) return yield* new Invalid({ message: "A notice can't start a thread" })
          rootAuthor = root.authorId
          threadStarts = root.lastReplyAt === null
          if (threadStarts && perms !== null) yield* requireFlag(perms, "CreateThreads")
        }
        const replyToId = input.replyToId ?? null
        let quotedAuthor: string | null = null
        if (replyToId !== null) {
          const [q] = yield* sql<{
            conversationId: string
            threadRootId: string | null
            alsoSentToRoom: boolean
            authorId: string
            deletedAt: number | null
            notice: boolean
          }>`
            SELECT conversation_id, thread_root_id, also_sent_to_room, author_id, deleted_at,
                   (kind = 'system' AND ref = ${GROUP_EVENT_REF}) AS notice
            FROM messages WHERE id = ${replyToId}`.pipe(Effect.orDie)
          if (!q || q.conversationId !== input.conversationId)
            return yield* new NotFound({ what: "message", id: replyToId })
          const sameFlow =
            input.threadRootId === null
              ? q.threadRootId === null || q.alsoSentToRoom
              : replyToId === input.threadRootId || q.threadRootId === input.threadRootId
          if (!sameFlow) return yield* new Invalid({ message: "You can only reply to a message here" })
          if (q.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
          if (q.notice) return yield* new Invalid({ message: "You can't reply to a notice" })
          quotedAuthor = q.authorId
        }
        const page: PageParts =
          input.kind === "bot-html"
            ? { images: pageImageUrls(input.body), files: pageFileUrls(input.body) }
            : { images: [], files: [] }
        const pageUses = page.images.length + page.files.length > 0
        const isReply = input.threadRootId !== null
        const alsoSent = isReply && input.alsoSentToRoom
        const mainFlow = !isReply || alsoSent

        if (request !== null && !asking)
          yield* conversations.acceptRequest(input.authorId as PersonId, input.conversationId)
        const result = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const t = yield* now
              // The row lock on the conversation hands out gapless seqs, even without the entity in front.
              const [{ seq }] = (yield* sql<{ seq: number }>`
                UPDATE conversations
                SET last_seq = last_seq + 1, last_message_at = ${t},
                    last_main_seq = CASE WHEN ${mainFlow} THEN last_seq + 1 ELSE last_main_seq END
                WHERE id = ${input.conversationId} RETURNING last_seq AS seq`) as [{ seq: number }]
              // Under that lock, so two sends at once are still one message. No row: accepted a moment ago.
              if (asking) {
                const [left] = yield* sql<{ sent: boolean }>`
                  SELECT sent_at IS NOT NULL AS sent FROM chat_requests WHERE conversation_id = ${input.conversationId} FOR UPDATE`
                if (left?.sent) return yield* new Forbidden(known("chat-request-waiting"))
                yield* sql`UPDATE chat_requests SET sent_at = ${t} WHERE conversation_id = ${input.conversationId}`
              }
              // Page source ("@media" in CSS) is not prose: it mentions nobody.
              const mentions =
                input.kind === "bot-html" || input.forwarded
                  ? []
                  : yield* resolveMentions(
                      input.conversationId,
                      input.authorId,
                      input.body,
                      // In a request nobody else speaks: a guest Bot would.
                      !asking && (perms === null || perms.includes("UseBots")),
                    )
              // Before a word of it reaches a Bot: the people who write to one agreed to where it sends it.
              if ((yield* notAllowed(mentions)).length > 0) return yield* new Forbidden(known("bot-consent"))
              const groupMentioned =
                perms !== null &&
                ctx?.conversation.roomId &&
                input.kind !== "bot-html" &&
                !input.forwarded &&
                (input.kind ?? "text") === "text"
                  ? yield* resolveGroupMentions(
                      input.conversationId,
                      ctx.conversation.roomId,
                      input.authorId,
                      input.body,
                      perms.includes("MentionEveryone"),
                    )
                  : []
              const gone = yield* holdMedia(rich?.mediaIds ?? []).pipe(Effect.provideService(SqlClient.SqlClient, sql))
              if (gone !== null) return yield* new NotFound({ what: "media", id: gone })
              const id = newId("m") as MessageId
              const inserted = yield* sql`
                INSERT INTO messages (id, conversation_id, seq, author_id, kind, body, thread_root_id, also_sent_to_room, reply_to_id, forwarded_from, forwarded_name, forwarded_person, decider_id, mentions,
                                      bot_turn_id, ref, streaming, client_id, created_at, content, thread_title, thread_title_by, tags, last_reply_at, story_id, story_reaction,
                                      link_url, link_preview_off, asked_by, visibility, via, page_images, stickers, media_kind, has_link)
                VALUES (${id}, ${input.conversationId}, ${seq}, ${input.authorId}, ${input.kind ?? "text"}, ${input.body},
                        ${input.threadRootId}, ${alsoSent}, ${replyToId}, ${input.forwardedFrom ?? null}, ${input.forwardedName ?? null}, ${input.forwardedPerson ?? null}, ${input.deciderId ?? null}, ${JSON.stringify(mentions)}::jsonb,
                        ${input.botTurnId ?? null}, ${input.ref ?? null}, ${input.streaming ?? false}, ${input.clientId}, ${t},
                        ${rich === null ? null : JSON.stringify(rich.stored)}::jsonb,
                        ${post?.title ?? null}, ${post ? "member" : null}, ${post?.tagIds ?? channelTags}::text[], ${post ? t : null},
                        ${input.story?.storyId ?? null}, ${input.story?.reaction ?? null},
                        ${linkUrl}, ${input.linkPreview === null}, ${input.askedBy ?? null}, ${visibility}, ${input.via ?? null},
                        ${input.kind === "bot-html" && !pageUses ? "[]" : null}::jsonb,
                        ${JSON.stringify(stickers)}::jsonb, ${rich?.mediaKind ?? null},
                        ${PREVIEWED_KINDS.has(input.kind ?? "text") && findLinks(input.body).length > 0})
                ON CONFLICT DO NOTHING RETURNING id`
              // A concurrent send with this clientId won: fail to roll back, so the seq it took here is not lost.
              if (inserted.length === 0) return yield* Effect.fail("duplicate" as const)
              if (rich && rich.mediaIds.length > 0)
                yield* sql`INSERT INTO message_media ${sql.insert(rich.mediaIds.map((media_id) => ({ message_id: id, media_id })) as never)}`
              // Whoever blocked the author hears nothing of a mention or reply; `inbox.create` leaves them out too.
              const deaf = yield* privacy.blockersOf(input.authorId, [
                ...mentions.map((m) => m.memberId),
                ...groupMentioned,
                ...(quotedAuthor ? [quotedAuthor] : []),
              ])
              if (mainFlow) {
                // A mention, or a reply quoting my message, puts the "@" marker on me.
                const mentioned = dedupe([
                  ...mentions.map((m) => m.memberId),
                  ...groupMentioned,
                  ...(quotedAuthor ? [quotedAuthor] : []),
                ]).filter((m) => m !== input.authorId && !deaf.has(m))
                if (mentioned.length > 0)
                  yield* sql`UPDATE participants SET last_mention_seq = ${seq}
                             WHERE conversation_id = ${input.conversationId} AND ${sql.in("member_id", mentioned)}`
              }
              if (isReply) {
                // A person's reply reopens a closed thread (Discord-style); a Bot's turn keeps working in it as is.
                yield* sql`UPDATE messages SET reply_count = reply_count + 1, last_reply_at = ${t}, last_reply_seq = ${seq},
                             thread_closed_at = CASE WHEN ${isPerson} THEN NULL ELSE thread_closed_at END,
                             thread_closed_by = CASE WHEN ${isPerson} THEN NULL ELSE thread_closed_by END
                           WHERE id = ${input.threadRootId}`
                // My own reply is never unread for me.
                if (isPerson)
                  yield* sql`INSERT INTO thread_reads (root_id, member_id, read_seq, read_at) VALUES (${input.threadRootId}, ${input.authorId}, ${seq}, ${t})
                             ON CONFLICT (root_id, member_id) DO UPDATE SET read_at = EXCLUDED.read_at,
                               read_seq = GREATEST(thread_reads.read_seq, EXCLUDED.read_seq)`
              }
              // Discord-style following: who replies, who is @mentioned in a reply, and the root's author when the
              // thread starts. Following again after leaving is the point, so only new rows are announced.
              // A Post's author follows it from the start (its `last_reply_at` is its creation, not a reply).
              const followedRoot = (isReply ? input.threadRootId! : id) as MessageId
              const followers = isReply
                ? dedupe([
                    input.authorId,
                    ...mentions.map((m) => m.memberId).filter((m) => !deaf.has(m)),
                    ...(threadStarts ? [rootAuthor!] : []),
                  ])
                    .filter((m) => m.startsWith("p_"))
                    .map((m) => ({ root_id: followedRoot, member_id: m, conversation_id: input.conversationId }))
                : post && isPerson
                  ? [{ root_id: followedRoot, member_id: input.authorId, conversation_id: input.conversationId }]
                  : []
              const followed =
                followers.length === 0
                  ? []
                  : (yield* sql<{ memberId: string }>`
                      INSERT INTO thread_subscriptions ${sql.insert(nonEmpty(followers))}
                      ON CONFLICT DO NOTHING RETURNING member_id`).map((r) => asPerson(r.memberId))

              // Inbox: a mention, or a reply to my message (one item per person, mention wins). Never for myself.
              // A page shows its title, never its source.
              const preview = (input.kind === "bot-html" ? (input.ref ?? "") : (rich?.preview ?? input.body)).slice(
                0,
                140,
              )
              const items: Array<NewInboxItem> = dedupe([...mentions.map((m) => m.memberId), ...groupMentioned])
                .filter((m) => m.startsWith("p_") && m !== input.authorId)
                .map((m) => ({
                  personId: asPerson(m),
                  kind: "mention",
                  actorId: asMember(input.authorId),
                  conversationId: input.conversationId,
                  messageId: id,
                  preview,
                }))
              // A reply to my thread or quoting me. A Bot's steps, approval cards and notices are not replies.
              const kind = input.kind ?? "text"
              const repliedTo = [
                kind === "bot-step" || kind === "approval" || kind === "system" ? null : rootAuthor,
                quotedAuthor,
              ]
              for (const author of repliedTo)
                if (
                  author !== null &&
                  author.startsWith("p_") &&
                  author !== input.authorId &&
                  !items.some((i) => i.personId === author)
                )
                  items.push({
                    personId: asPerson(author),
                    kind: "reply",
                    actorId: asMember(input.authorId),
                    conversationId: input.conversationId,
                    messageId: id,
                    preview,
                  })
              const created = yield* inbox.create(items)
              // A reply that is still being written notifies when it is finished (`setBody`).
              if (!input.streaming) yield* pushQueue.message(id, kind)
              // Sending catches the author up (read and delivered), which others see as their messages read.
              const moved = mainFlow
                ? yield* conversations.moveMarks(input.authorId, input.conversationId, { readSeq: seq })
                : null
              return { id, created, moved, followed, followedRoot }
            }),
          )
          .pipe(
            Effect.catchTag("SqlError", Effect.die),
            Effect.catch((e) => (e === "duplicate" ? Effect.succeed(null) : Effect.fail(e))),
          )
        if (result === null) {
          // Lost the race on `clientId`: the first message is the answer.
          const dup = yield* findDup(input.conversationId, input.authorId, input.clientId!)
          return dup ?? (yield* Effect.die("duplicate clientId without a stored message"))
        }

        const message = yield* view(result.id, input.authorId).pipe(Effect.orDie)
        // The other person hears of a request with its message: the row first, so an app knows where it goes.
        if (asking) {
          const row = yield* conversations.conversationRow(request!.to as PersonId, input.conversationId)
          if (row) yield* events.publish([request!.to as PersonId], { _tag: "HomeRowUpserted", row })
        }
        if (result.moved) yield* conversations.announce(input.conversationId, result.moved)
        yield* publishMessage(input.conversationId, message)
        if (isReply) yield* publishMessage(input.conversationId, yield* view(input.threadRootId!).pipe(Effect.orDie))
        if (inChannel) yield* channels.changed(input.conversationId, !isReply)
        yield* fillPreview(input.authorId, result.id, linkUrl)
        if (pageUses) yield* fillPageImages(input.authorId, result.id, page)
        for (const item of result.created) yield* events.publish([item.personId], { _tag: "InboxCreated", item })
        const mutes = yield* threadMutes(sql, result.followed, result.followedRoot).pipe(Effect.orDie)
        for (const person of result.followed)
          yield* events.publish([person], {
            _tag: "ThreadSubscribed",
            conversationId: input.conversationId,
            rootMessageId: result.followedRoot,
            subscribed: true,
            mutedUntil: mutes.get(person) ?? null,
          })
        return message
      })

      const forward = Effect.fn("MessageService.forward")(function* (
        me: PersonId,
        messageIds: ReadonlyArray<MessageId>,
        toConversationId: ConversationId,
        hideSender: boolean,
        clientId: string,
      ) {
        const target = yield* conversations.require(toConversationId, me)
        // A resend after the sources were deleted still gets the first copies.
        const first = yield* Effect.forEach(messageIds, (_, i) => findDup(toConversationId, me, `${clientId}:${i}`))
        if (first.every((m) => m !== null)) return first as Array<Message>
        // All or none, and a request takes one message.
        if (target.conversation.request?.from === me && messageIds.length > 1)
          return yield* new Forbidden(known("chat-request-waiting"))
        const sources = yield* Effect.forEach(messageIds, (id) =>
          Effect.gen(function* () {
            const row = yield* byId(id).pipe(Effect.catchTag("SqlError", Effect.die))
            yield* conversations.require(row.conversationId as ConversationId, me)
            yield* requireShown(sql, row, me)
            if (row.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
            if ((row.kind !== "text" && row.kind !== "bot-reply") || row.streaming)
              return yield* new Invalid({ message: "This message can't be forwarded" })
            return row
          }),
        )
        // A channel's post is forwarded as from the channel, never from its author.
        const fromChannels = new Map(
          (yield* sql<{ conversationId: string; name: string }>`
            SELECT conversation_id, name FROM channels WHERE ${sql.in("conversation_id", dedupe(sources.map((r) => r.conversationId)))}`.pipe(
            Effect.orDie,
          )).map((r) => [r.conversationId, r.name] as const),
        )
        yield* checkRate(`${toConversationId}:${me}`)
        // Their words too, before the first copy: one that breaks the rules must not leave the ones before it posted. Whoever
        // may not post here hears that instead, from `send`.
        if (
          target.conversation.kind === "channel" &&
          ((yield* accessToConversation(sql, toConversationId, me).pipe(Effect.orDie))?.admin ?? false)
        )
          yield* filter.check(sources.flatMap((row) => [row.body, ...contentWords(row.content)]))
        // "Who can add a link to my profile when forwarding my messages": the original author's rule, asked of the
        // forwarder, decides whether the copy links to them or shows only their name.
        const origins = dedupe(
          sources.flatMap((row) => {
            const origin = row.forwardedFrom ?? (row.forwardedName === null ? row.authorId : null)
            return !hideSender &&
              !fromChannels.has(row.conversationId) &&
              origin !== null &&
              origin.startsWith("p_") &&
              origin !== me
              ? [origin]
              : []
          }),
        )
        const linkable = new Set(
          origins.length === 0
            ? []
            : yield* Effect.forEach(origins, (o) => privacy.canSee(me, o, "forwards")).pipe(
                Effect.map((answers) => origins.filter((_, i) => answers[i])),
              ),
        )
        const names = new Map(
          origins.length === 0
            ? []
            : (yield* sql<{ id: string; displayName: string }>`
                SELECT id, display_name FROM accounts WHERE ${sql.in("id", origins)}`.pipe(Effect.orDie)).map(
                (r) => [r.id, r.displayName] as const,
              ),
        )
        return yield* Effect.forEach(sources, (row, i) => {
          const channelName = fromChannels.get(row.conversationId)
          if (channelName !== undefined && row.threadRootId === null && !hideSender)
            return send({
              conversationId: toConversationId,
              authorId: me,
              body: row.body,
              stickers: row.stickers,
              content: row.content,
              clientId: `${clientId}:${i}`,
              threadRootId: null,
              alsoSentToRoom: false,
              linkPreview: row.linkUrl === null ? null : { url: row.linkUrl },
              forwardedFrom: null,
              forwardedName: channelName,
              forwarded: true,
            })
          const origin = row.forwardedFrom ?? (row.forwardedName === null ? row.authorId : null)
          const hidden = hideSender || origin === null
          const nameOnly = hideSender ? null : origin === null ? row.forwardedName : null
          const unlinked =
            !hidden && origin !== null && origin.startsWith("p_") && origin !== me && !linkable.has(origin)
          return send({
            conversationId: toConversationId,
            authorId: me,
            body: row.body,
            stickers: row.stickers,
            content: row.content,
            clientId: `${clientId}:${i}`,
            threadRootId: null,
            alsoSentToRoom: false,
            linkPreview: row.linkUrl === null ? null : { url: row.linkUrl },
            forwardedFrom: hidden || unlinked ? null : (origin as MemberId),
            forwardedName: unlinked ? (names.get(origin!) ?? null) : nameOnly,
            forwardedPerson: unlinked ? origin : nameOnly === null ? null : row.forwardedPerson,
            forwarded: true,
          })
        })
      })

      const loadOwned = Effect.fnUntraced(function* (actor: PersonId, messageId: MessageId) {
        const row = yield* byId(messageId).pipe(Effect.catchTag("SqlError", Effect.die))
        const ctx = yield* conversations.require(row.conversationId as ConversationId, actor)
        yield* requireShown(sql, row, actor)
        return { row, ...ctx }
      })

      const isChannelAdmin = (row: MessageRow, actor: string) =>
        accessToConversation(sql, row.conversationId, actor).pipe(
          Effect.map((a) => a?.admin ?? false),
          Effect.orDie,
        )

      const edit = Effect.fn("MessageService.edit")(
        function* (actor: PersonId, messageId: MessageId, body: string, spans?: ReadonlyArray<StickerSpan>) {
          const { row, conversation } = yield* loadOwned(actor, messageId)
          if (row.authorId !== actor) return yield* new Forbidden({ message: "Only the author can edit a message" })
          yield* acceptedFirst(conversation, actor)
          if (conversation.kind === "channel" && row.threadRootId === null && !(yield* isChannelAdmin(row, actor)))
            return yield* new Forbidden({ message: "Only the channel's admins can edit a post" })
          if (row.kind === "system" && row.ref === GROUP_EVENT_REF)
            return yield* new Invalid({ message: "Notices can't be edited" })
          if (row.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
          if (body === "" && row.content === null) return yield* new Invalid({ message: "A message needs text" })
          if (conversation.kind === "channel") yield* filter.check([body])
          const t = yield* now
          const perms = yield* roomPermissions(conversation.roomId, actor, "text")
          // Editing is speaking again: a room that has since taken away the right to send takes away the edit.
          if (perms !== null) yield* requireFlag(perms, row.threadRootId !== null ? "SendInThreads" : "SendMessages")
          const mentions = yield* resolveMentions(
            row.conversationId as ConversationId,
            actor,
            body,
            perms === null || perms.includes("UseBots"),
          )
          const stickers = spans ? yield* checkSpans(sql, actor, body, spans, row) : keepStickers(row, body)
          const content = (yield* view(messageId, actor).pipe(Effect.orDie)).content
          // The preview follows the text: its link while it is still there, else the new first link, unless removed.
          const [{ off }] = (yield* sql<{ off: boolean }>`
            SELECT link_preview_off AS off FROM messages WHERE id = ${messageId}`) as [{ off: boolean }]
          const links = findLinks(body)
          const linkUrl =
            off || !PREVIEWED_KINDS.has(row.kind)
              ? null
              : row.linkUrl !== null && links.includes(row.linkUrl)
                ? row.linkUrl
                : (links[0] ?? null)
          yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`UPDATE messages SET body = ${body}, mentions = ${JSON.stringify(mentions)}::jsonb, stickers = ${JSON.stringify(stickers)}::jsonb, edited_at = ${t}, link_url = ${linkUrl}, has_link = ${PREVIEWED_KINDS.has(row.kind) && links.length > 0} WHERE id = ${messageId}`
                // The Inbox shows what the message says now.
                const preview = content ? contentSummary(content, body) : body
                yield* sql`UPDATE inbox_items SET preview = ${preview.slice(0, 140)} WHERE message_id = ${messageId}`
              }),
            )
            .pipe(Effect.orDie)
          const message = yield* view(messageId, actor).pipe(Effect.orDie)
          yield* publishMessage(message.conversationId, message)
          yield* publishQuoting(message.conversationId, messageId)
          if (conversation.kind === "channel")
            yield* channels.changed(message.conversationId, row.threadRootId === null)
          yield* fillPreview(actor, messageId, linkUrl)
          return message
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const del = Effect.fn("MessageService.delete")(function* (actor: PersonId, messageId: MessageId) {
        const { row, conversation } = yield* loadOwned(actor, messageId)
        if (row.authorId !== actor && conversation.kind === "channel") {
          // A channel's admins moderate every post and comment.
          if (!(yield* isChannelAdmin(row, actor)))
            return yield* new Forbidden({ message: "Only the author can delete a message here" })
        } else if (row.authorId !== actor) {
          // Other people's messages: only in a room, and with ManageMessages there.
          if (conversation.roomId === null)
            return yield* new Forbidden({ message: "Only the author can delete a message here" })
          yield* permissions.require(inRoom(conversation.roomId as RoomId), actor, "ManageMessages")
        }
        yield* erase(row, conversation.kind === "channel")
        if (conversation.request?.from === actor)
          yield* conversations.withdrawRequest(actor, row.conversationId as ConversationId)
      })

      /** Deletes the message for everyone. Whether that is allowed was asked. */
      const erase = Effect.fnUntraced(function* (row: MessageRow, inChannel: boolean) {
        if (row.deletedAt !== null) return
        const messageId = row.id as MessageId
        const t = yield* now
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // Conversation, message, files: every delete locks in this order.
              yield* sql`SELECT 1 FROM conversations WHERE id = ${row.conversationId} FOR UPDATE`
              yield* sql`UPDATE messages SET body = '', content = NULL, link_url = NULL, page_images = NULL, poll_closed_at = NULL, mentions = '[]'::jsonb, stickers = '[]'::jsonb, thread_title = NULL, thread_title_by = NULL, deleted_at = ${t} WHERE id = ${messageId}`
              yield* dropMessageFiles(sql`m.id = ${messageId}`)
              yield* sql`DELETE FROM poll_votes WHERE message_id = ${messageId}`
              yield* sql`DELETE FROM todo_marks WHERE message_id = ${messageId}`
              // A deleted message's text must not live on in anyone's Inbox.
              yield* sql`UPDATE inbox_items SET preview = '' WHERE message_id = ${messageId}`
              yield* dropPins(sql, [messageId])
              if (row.threadRootId !== null)
                yield* sql`UPDATE messages SET reply_count = GREATEST(reply_count - 1, 0) WHERE id = ${row.threadRootId}`
            }),
          )
          .pipe(Effect.orDie, Effect.provideService(SqlClient.SqlClient, sql))
        const conversationId = row.conversationId as ConversationId
        yield* publishMessage(conversationId, yield* view(messageId).pipe(Effect.orDie))
        yield* publishQuoting(conversationId, messageId)
        if (row.threadRootId !== null)
          yield* publishMessage(conversationId, yield* view(row.threadRootId).pipe(Effect.orDie))
        if (inChannel) yield* channels.changed(conversationId, row.threadRootId === null)
      })

      const removeReported = Effect.fn("MessageService.removeReported")(function* (messageId: MessageId) {
        const row = yield* byId(messageId).pipe(
          Effect.catchTags({ SqlError: Effect.die, NotFound: () => Effect.succeed(null) }),
        )
        if (row === null) return
        const [c] = yield* sql<{ kind: string }>`SELECT kind FROM conversations WHERE id = ${row.conversationId}`.pipe(
          Effect.orDie,
        )
        yield* erase(row, c?.kind === "channel")
      })

      const deleteItem = Effect.fn("MessageService.deleteItem")(
        function* (actor: PersonId, messageId: MessageId, mediaId: MediaId) {
          const { row, conversation } = yield* loadOwned(actor, messageId)
          if (row.authorId !== actor)
            return yield* new Forbidden({ message: "Only the author can delete an album's items" })
          const last = yield* sql.withTransaction(
            Effect.gen(function* () {
              // Locked, so two items deleted at once leave neither back.
              const [m] = yield* sql<{ body: string; content: NewContent | null; deletedAt: number | null }>`
                SELECT body, content, deleted_at FROM messages WHERE id = ${messageId} FOR UPDATE`
              if (!m || m.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
              if (m.content?._tag !== "media") return yield* new Invalid({ message: "This message has no files" })
              const items = m.content.items.filter((i) => i._tag !== "upload" || i.mediaId !== mediaId)
              if (items.length === m.content.items.length) return yield* new NotFound({ what: "media", id: mediaId })
              if (items.length === 0) return true
              const stored = { _tag: "media", items } as unknown as NewContent
              yield* sql`UPDATE messages SET content = ${JSON.stringify(stored)}::jsonb WHERE id = ${messageId}`
              // Nobody reads the file through this message any more; one that nothing else uses goes for good.
              yield* sql`DELETE FROM message_media WHERE message_id = ${messageId} AND media_id = ${mediaId}`
              yield* trashUnusedMedia([mediaId]).pipe(Effect.provideService(SqlClient.SqlClient, sql))
              const left = yield* sql<MediaRow>`
                SELECT ${sql.unsafe(MEDIA_COLUMNS)} FROM media WHERE id IN (SELECT media_id FROM message_media WHERE message_id = ${messageId})`
              yield* sql`UPDATE inbox_items SET preview = ${storedSummary(stored, left, m.body).slice(0, 140)} WHERE message_id = ${messageId}`
              return false
            }),
          )
          if (last) yield* del(actor, messageId)
          const message = yield* view(messageId, actor)
          if (!last) {
            yield* publishMessage(message.conversationId, message)
            yield* publishQuoting(message.conversationId, messageId)
            if (conversation.kind === "channel")
              yield* channels.changed(message.conversationId, row.threadRootId === null)
          }
          return message
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const react = Effect.fn("MessageService.react")(function* (
        actor: PersonId,
        messageId: MessageId,
        emoji: string,
        on: boolean,
        stickerId: StickerId | null = null,
      ) {
        const { row, conversation } = yield* loadOwned(actor, messageId)
        yield* acceptedFirst(conversation, actor)
        if (row.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
        if (on && row.kind === "system" && row.ref === GROUP_EVENT_REF)
          return yield* new Invalid({ message: "Notices can't get reactions" })
        if (on && conversation.roomId !== null)
          yield* permissions.require(inRoom(conversation.roomId as RoomId), actor, "React")
        const kind = stickerId ?? emoji
        if (on) {
          let fallback: string = emoji
          if (stickerId !== null) {
            const sticker = (yield* visibleStickers(sql, actor, [stickerId]).pipe(Effect.orDie)).get(stickerId)
            if (!sticker) return yield* NOT_VISIBLE
            fallback = sticker.tags[0]!
          }
          const [{ n }] = (yield* sql<{ n: number }>`
            SELECT count(DISTINCT COALESCE(sticker_id, emoji))::int AS n FROM reactions
            WHERE message_id = ${messageId} AND COALESCE(sticker_id, emoji) <> ${kind}`.pipe(Effect.orDie)) as [
            { n: number },
          ]
          if (n >= MAX_REACTION_KINDS)
            return yield* new Invalid({ message: "Too many different reactions on this message" })
          const t = yield* now
          yield* sql`INSERT INTO reactions (message_id, member_id, emoji, sticker_id, created_at) VALUES (${messageId}, ${actor}, ${fallback}, ${stickerId}, ${t}) ON CONFLICT DO NOTHING`.pipe(
            Effect.orDie,
          )
        } else {
          yield* sql`DELETE FROM reactions WHERE message_id = ${messageId} AND member_id = ${actor} AND COALESCE(sticker_id, emoji) = ${kind}`.pipe(
            Effect.orDie,
          )
        }
        const message = yield* view(messageId, actor).pipe(Effect.orDie)
        yield* publishMessage(message.conversationId, message)
        return message
      })

      /** Through a link that shows some topics, a reader sees those posts only (everyone else: all). */
      const readableTopics = Effect.fnUntraced(function* (kind: string, conversationId: string, me: string) {
        if (kind !== "channel") return { topics: null } satisfies Pick<Access, "topics">
        const a = yield* accessToConversation(sql, conversationId, me).pipe(Effect.orDie)
        return { topics: a?.topics ?? null } satisfies Pick<Access, "topics">
      })

      const list = Effect.fn("MessageService.list")(function* (
        me: PersonId,
        conversationId: ConversationId,
        beforeSeq: number | null,
        limit: number,
      ) {
        const { conversation } = yield* conversations.require(conversationId, me)
        const topics = yield* readableTopics(conversation.kind, conversationId, me)
        const rows = yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m
          WHERE m.conversation_id = ${conversationId} AND (m.thread_root_id IS NULL OR m.also_sent_to_room)
            AND ${topicFilter(sql, topics)} AND ${notHidden(sql, me)}
            AND (${beforeSeq}::int IS NULL OR m.seq < ${beforeSeq})
          ORDER BY m.seq DESC LIMIT ${Math.min(limit, 100)}`.pipe(Effect.orDie)
        return (yield* loadMessages(sql, [...rows].reverse(), me).pipe(Effect.orDie)) as Array<Message>
      })

      // One range of messages_media_kind or messages_links (searchIndexes.ts), which hold only these messages. The
      // predicates are literal SQL (not parameters) so the planner matches the partial indexes.
      const shared = Effect.fn("MessageService.shared")(function* (
        me: PersonId,
        conversationId: ConversationId,
        kind: SharedKind,
        beforeSeq: number | null,
        limit: number,
      ) {
        const { conversation } = yield* conversations.require(conversationId, me)
        const topics = yield* readableTopics(conversation.kind, conversationId, me)
        const rows = yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m
          WHERE m.conversation_id = ${conversationId} AND m.deleted_at IS NULL
            AND ${kind === "links" ? sql`m.has_link` : sql`m.media_kind = ${kind}`}
            AND ${beforeSeq === null ? sql`TRUE` : sql`m.seq < ${beforeSeq}`}
            AND ${topicFilter(sql, topics)} AND ${notHidden(sql, me)}
          ORDER BY m.seq DESC LIMIT ${Math.min(limit, 100)}`.pipe(Effect.orDie)
        return (yield* loadMessages(sql, rows, me).pipe(Effect.orDie)) as Array<Message>
      })

      // Walks the conversation newest first on messages_conversation_seq and stops at `limit` hits; no
      // trigram index, so a query with no hit reads the whole conversation (measured in the PR).
      const search = Effect.fn("MessageService.search")(function* (
        me: PersonId,
        conversationId: ConversationId,
        query: string,
        limit: number,
      ) {
        const { conversation } = yield* conversations.require(conversationId, me)
        const topics = yield* readableTopics(conversation.kind, conversationId, me)
        const text = query.trim()
        if (searchText(text).length < 2) return yield* new Invalid({ message: "Type at least 2 characters" })
        const rows = yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m
          WHERE m.conversation_id = ${conversationId} AND m.deleted_at IS NULL
            AND ${topicFilter(sql, topics)} AND ${notHidden(sql, me)}
            AND m.kind IN ('text', 'bot-reply') AND ${bodyMatches(sql, text)}
          ORDER BY m.seq DESC LIMIT ${Math.min(limit, 50)}`.pipe(Effect.orDie)
        return (yield* loadMessages(sql, rows, me).pipe(Effect.orDie)) as Array<Message>
      })

      const thread = Effect.fn("MessageService.thread")(function* (
        me: PersonId,
        rootId: MessageId,
        beforeSeq: number | null,
        limit: number,
      ) {
        const { row, conversation } = yield* loadOwned(me, rootId)
        if (row.threadRootId !== null) return yield* new Invalid({ message: "Not a thread root" })
        const topics = yield* readableTopics(conversation.kind, row.conversationId, me)
        if (!topicVisible(topics, row.tags[0] ?? null)) return yield* new NotFound({ what: "message", id: rootId })
        const replies = yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m
          WHERE m.thread_root_id = ${rootId} AND ${notHidden(sql, me)} AND (${beforeSeq}::int IS NULL OR m.seq < ${beforeSeq})
          ORDER BY m.seq DESC LIMIT ${Math.min(limit, 100)}`.pipe(Effect.orDie)
        const [root, ...rest] = yield* loadMessages(sql, [row, ...[...replies].reverse()], me).pipe(Effect.orDie)
        const joined =
          yield* sql`SELECT 1 FROM thread_subscriptions WHERE root_id = ${rootId} AND member_id = ${me}`.pipe(
            Effect.orDie,
          )
        // A root I deleted for myself: its Thread still opens (from a mention, say), without what it said.
        const [hidden] = yield* sql<{ at: number }>`
          SELECT at FROM message_hides WHERE member_id = ${me} AND message_id = ${rootId}`.pipe(Effect.orDie)
        return {
          root: hidden ? tombstone(root!, hidden.at) : root!,
          replies: rest,
          subscribed: joined.length > 0,
          mutedUntil: yield* threadMutedUntil(sql, me, rootId).pipe(Effect.orDie),
        }
      })

      const isForumRoot = (conversationId: string) =>
        sql`SELECT 1 FROM rooms WHERE conversation_id = ${conversationId} AND kind = 'forum'`.pipe(
          Effect.map((r) => r.length > 0),
          Effect.orDie,
        )

      const rename = Effect.fn("MessageService.rename")(
        function* (actor: PersonId, rootId: MessageId, raw: string | null) {
          const { row, conversation } = yield* loadOwned(actor, rootId)
          yield* acceptedFirst(conversation, actor)
          if (row.threadRootId !== null) return yield* new Invalid({ message: "Not a thread root" })
          if (row.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
          const title = raw?.trim() || null
          if (title === null && row.threadTitle !== null && (yield* isForumRoot(row.conversationId)))
            return yield* new Invalid({ message: "A Post needs a title" })
          if (title !== null && title.length > MAX_THREAD_TITLE)
            return yield* new Invalid({ message: `A thread name is at most ${MAX_THREAD_TITLE} characters` })
          if (conversation.kind === "channel" && title !== row.threadTitle) yield* filter.check([title])
          yield* sql`UPDATE messages SET thread_title = ${title}, thread_title_by = ${title === null ? null : "member"} WHERE id = ${rootId}`
          const message = yield* view(rootId, actor)
          yield* publishMessage(message.conversationId, message)
          return message
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      /** What a Bot writes into a Channel's post or comment that breaks the server's rules. */
      const heldBack = Effect.fnUntraced(function* (messageId: MessageId, text: string) {
        if (!(yield* filter.breaks([text]))) return false
        const inChannel = yield* sql`
          SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE m.id = ${messageId} AND c.kind = 'channel'`
        return inChannel.length > 0
      })

      const setThreadTitleFromT3 = Effect.fn("MessageService.setThreadTitleFromT3")(function* (
        rootId: MessageId,
        raw: string,
      ) {
        const title = raw.trim().slice(0, MAX_THREAD_TITLE)
        if (title.length === 0 || (yield* heldBack(rootId, title))) return
        const changed = yield* sql`
          UPDATE messages SET thread_title = ${title}, thread_title_by = 't3'
          WHERE id = ${rootId} AND thread_root_id IS NULL AND deleted_at IS NULL
            AND thread_title_by IS DISTINCT FROM 'member' AND thread_title IS DISTINCT FROM ${title}
          RETURNING id`
        if (changed.length === 0) return
        const message = yield* view(rootId)
        yield* publishMessage(message.conversationId, message)
      }, Effect.orDie)

      const receipts = Effect.fn("MessageService.receipts")(
        function* (actor: PersonId, messageId: MessageId) {
          const { row, conversation } = yield* loadOwned(actor, messageId)
          if (row.authorId !== actor)
            return yield* new Forbidden({ message: "Only the author can see who read a message" })
          // One query for every member. The state is the member's marks. A time is the first log row that reaches
          // the seq: marks only move forward, so `at` rises with `seq` and ORDER BY seq LIMIT 1 is one index probe.
          const rows = yield* sql<{
            memberId: string
            lastReadSeq: number
            lastDeliveredSeq: number
            readReceipts: boolean | null
            deliveredAt: number | null
            readAt: number | null
          }>`
            SELECT p.member_id, p.last_read_seq, p.last_delivered_seq, pe.read_receipts,
              (SELECT l.at FROM receipt_log l WHERE l.conversation_id = p.conversation_id
                AND l.member_id = p.member_id AND l.kind = 'delivered' AND l.seq >= ${row.seq}
                ORDER BY l.seq LIMIT 1) AS delivered_at,
              (SELECT l.at FROM receipt_log l WHERE l.conversation_id = p.conversation_id
                AND l.member_id = p.member_id AND l.kind = 'read' AND l.seq >= ${row.seq}
                ORDER BY l.seq LIMIT 1) AS read_at
            FROM participants p LEFT JOIN people pe ON pe.id = p.member_id
            WHERE p.conversation_id = ${row.conversationId} AND p.member_id <> ${actor}
            ORDER BY p.member_id LIMIT ${MEMBER_CAP}`
          // Log rows older than RECEIPT_TIMES_MS are pruned, so only a message inside the window has true times.
          const timed = row.createdAt >= (yield* now) - RECEIPT_TIMES_MS
          // Read receipts work both ways: with mine off I see no one's reads, and a reader with theirs off shows none.
          const [mine] = yield* sql<{ readReceipts: boolean }>`SELECT read_receipts FROM people WHERE id = ${actor}`
          return rows.map((r) => {
            // Someone who hasn't accepted my request: I don't learn that they have my message.
            if (conversation.request?.to === r.memberId)
              return { memberId: asMember(r.memberId), state: "sent" as const, deliveredAt: null, readAt: null }
            const reads = mine?.readReceipts !== false && r.readReceipts !== false
            return {
              memberId: asMember(r.memberId),
              state: (reads && r.lastReadSeq >= row.seq
                ? "read"
                : r.lastDeliveredSeq >= row.seq || r.lastReadSeq >= row.seq
                  ? "delivered"
                  : "sent") as MessageReceipt["state"],
              deliveredAt: timed ? r.deliveredAt : null,
              readAt: timed && reads ? r.readAt : null,
            }
          })
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      /** An undeleted message with `tag` content in a conversation `actor` is in; anyone else gets NotFound. */
      const loadContentMessage = Effect.fnUntraced(function* (
        actor: string,
        messageId: MessageId,
        tag: "poll" | "todo",
      ) {
        const row = yield* byId(messageId).pipe(Effect.catchTag("SqlError", Effect.die))
        const { conversation } = yield* conversations
          .require(row.conversationId as ConversationId, actor)
          .pipe(Effect.catchTag("Forbidden", () => Effect.fail(new NotFound({ what: "message", id: messageId }))))
        yield* requireShown(sql, row, actor)
        yield* acceptedFirst(conversation, actor)
        if (row.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
        const content = row.content
        if (content?._tag !== tag) return yield* new Invalid({ message: `This message has no ${tag}` })
        return { row, content }
      })

      const vote = Effect.fn("MessageService.vote")(function* (
        actor: string,
        messageId: MessageId,
        optionIds: ReadonlyArray<LocalId>,
      ) {
        const { content } = yield* loadContentMessage(actor, messageId, "poll")
        if (content._tag !== "poll") return yield* Effect.die("unreachable")
        const { options, multiple } = content.poll
        if (new Set(optionIds).size !== optionIds.length || !optionIds.every((o) => options.some((x) => x.id === o)))
          return yield* new Invalid({ message: "Unknown option" })
        if (optionIds.length > 1 && !multiple) return yield* new Invalid({ message: "This poll takes one answer" })
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // Exclusive row lock: a member's votes run one at a time, a `closePoll` waits for the votes in flight, and a vote after it sees the poll closed.
              const [m] = yield* sql<{ pollClosedAt: number | null }>`
                SELECT poll_closed_at FROM messages WHERE id = ${messageId} FOR UPDATE`
              if (m?.pollClosedAt != null) return yield* new Invalid({ message: "This poll is closed" })
              yield* sql`DELETE FROM poll_votes WHERE message_id = ${messageId} AND member_id = ${actor}`
              if (optionIds.length > 0)
                yield* sql`INSERT INTO poll_votes ${sql.insert(
                  optionIds.map((option_id) => ({ message_id: messageId, option_id, member_id: actor })) as never,
                )} ON CONFLICT DO NOTHING`
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        const message = yield* view(messageId, actor).pipe(Effect.orDie)
        yield* publishMessage(message.conversationId, message)
        return message
      })

      const closePoll = Effect.fn("MessageService.closePoll")(function* (actor: string, messageId: MessageId) {
        const { row } = yield* loadContentMessage(actor, messageId, "poll")
        if (row.authorId !== actor) return yield* new Forbidden({ message: "Only the author can close a poll" })
        const t = yield* now
        const closed = yield* sql`
          UPDATE messages SET poll_closed_at = ${t} WHERE id = ${messageId} AND poll_closed_at IS NULL RETURNING id`.pipe(
          Effect.orDie,
        )
        const message = yield* view(messageId, actor).pipe(Effect.orDie)
        if (closed.length > 0) yield* publishMessage(message.conversationId, message)
        return message
      })

      const mark = Effect.fn("MessageService.mark")(function* (
        actor: string,
        messageId: MessageId,
        itemId: LocalId,
        done: boolean,
      ) {
        const { row, content } = yield* loadContentMessage(actor, messageId, "todo")
        if (content._tag !== "todo") return yield* Effect.die("unreachable")
        if (!content.todo.items.some((i) => i.id === itemId)) return yield* new Invalid({ message: "Unknown item" })
        if (row.authorId !== actor && !content.todo.othersCanMark)
          return yield* new Forbidden({ message: "Only the author can mark items on this list" })
        const t = yield* now
        const changed = done
          ? yield* sql`
              INSERT INTO todo_marks (message_id, item_id, member_id, at) VALUES (${messageId}, ${itemId}, ${actor}, ${t})
              ON CONFLICT DO NOTHING RETURNING item_id`.pipe(Effect.orDie)
          : yield* sql`DELETE FROM todo_marks WHERE message_id = ${messageId} AND item_id = ${itemId} RETURNING item_id`.pipe(
              Effect.orDie,
            )
        const message = yield* view(messageId, actor).pipe(Effect.orDie)
        if (changed.length > 0) yield* publishMessage(message.conversationId, message)
        return message
      })

      const conversationOf = (messageId: MessageId) =>
        sql<{ conversationId: string }>`SELECT conversation_id FROM messages WHERE id = ${messageId}`.pipe(
          Effect.orDie,
          Effect.flatMap(([r]) =>
            r
              ? Effect.succeed(r.conversationId as ConversationId)
              : Effect.fail(new NotFound({ what: "message", id: messageId })),
          ),
        )

      interface WrittenReply {
        readonly authorId: string
        readonly conversationId: string
        readonly seq: number
        readonly mainFlow: boolean
      }

      /** A Bot reply that isn't being written any more mentions who it names (a team handoff reads these), as a sent message would. */
      const mentionsOfReply = Effect.fnUntraced(function* (id: MessageId, reply: WrittenReply, body: string) {
        const [conv] = yield* sql<{ roomId: string | null }>`
          SELECT r.id AS room_id FROM conversations c LEFT JOIN rooms r ON r.conversation_id = c.id WHERE c.id = ${reply.conversationId}`
        const perms = yield* roomPermissions(conv?.roomId ?? null, reply.authorId, "bot-reply").pipe(
          Effect.orElseSucceed(() => [] as PermissionSet),
        )
        const mentions = yield* resolveMentions(
          reply.conversationId as ConversationId,
          reply.authorId,
          body,
          perms === null || perms.includes("UseBots"),
        )
        yield* sql`UPDATE messages SET mentions = ${JSON.stringify(mentions)}::jsonb WHERE id = ${id}`
        return mentions
      })

      /** The "@" marker and the Inbox item of whoever a finished reply names: `send` saw it empty. At most one item each. */
      const tellMentioned = Effect.fnUntraced(function* (
        id: MessageId,
        reply: WrittenReply,
        body: string,
        mentions: ReadonlyArray<Mention>,
      ) {
        // Not whoever deleted it only for themselves while it was being written.
        const hidden = yield* sql<{ memberId: string }>`SELECT member_id FROM message_hides WHERE message_id = ${id}`
        const named = dedupe(mentions.map((m) => m.memberId as string)).filter(
          (m) => m.startsWith("p_") && m !== reply.authorId && !hidden.some((h) => h.memberId === m),
        )
        if (named.length === 0) return []
        if (reply.mainFlow)
          yield* sql`UPDATE participants SET last_mention_seq = GREATEST(last_mention_seq, ${reply.seq})
                     WHERE conversation_id = ${reply.conversationId} AND ${sql.in("member_id", named)}`
        const told = yield* sql<{ personId: string }>`
          SELECT person_id FROM inbox_items
          WHERE message_id = ${id} AND kind IN ('mention', 'reply') AND NOT pin AND ${sql.in("person_id", named)}`
        return yield* inbox.create(
          named
            .filter((m) => !told.some((r) => r.personId === m))
            .map((m) => ({
              personId: asPerson(m),
              kind: "mention",
              actorId: asMember(reply.authorId),
              conversationId: reply.conversationId as ConversationId,
              messageId: id,
              preview: body.slice(0, 140),
            })),
        )
      })

      const setBody = Effect.fn("MessageService.setBody")(function* (
        messageId: MessageId,
        written: string,
        streaming: boolean,
        quiet = false,
      ) {
        // Nobody can be told to change a reply that is on screen already: what it said until now stays while it is
        // written, and its end says why it has no more.
        const held = yield* heldBack(messageId, written)
        if (held && streaming) return
        const body = held ? "Stopped: this reply breaks the server's rules." : written
        // A deleted message stays blank, and nothing is published for a write that changed nothing.
        // A finished Bot reply previews its first link.
        const finalLink = streaming ? null : (findLinks(body)[0] ?? null)
        const t = yield* now
        const { rows: changed, created } = yield* sql.withTransaction(
          Effect.gen(function* () {
            // The conversation before the message, as `send` locks them.
            if (!streaming)
              yield* sql`
                SELECT 1 FROM conversations WHERE id = (SELECT conversation_id FROM messages WHERE id = ${messageId})
                FOR NO KEY UPDATE`
            const [before] = yield* sql<{ streaming: boolean }>`
              SELECT streaming FROM messages WHERE id = ${messageId} FOR UPDATE`
            const finished = before?.streaming === true && !streaming
            const rows = yield* sql<{
              authorId: string
              linkUrl: string | null
              kind: string
              conversationId: string
              seq: number
              mainFlow: boolean
            }>`
              UPDATE messages SET body = ${body}, streaming = ${streaming},
                finished_at = CASE WHEN ${finished} THEN ${t}::float8 ELSE finished_at END,
                has_link = kind = 'bot-reply' AND ${findLinks(body).length > 0},
                link_url = CASE WHEN kind = 'bot-reply' AND NOT link_preview_off THEN ${finalLink} ELSE link_url END
              WHERE id = ${messageId} AND deleted_at IS NULL RETURNING author_id, link_url, kind, conversation_id, seq,
                (thread_root_id IS NULL OR also_sent_to_room) AS main_flow`
            const done = rows[0]
            if (streaming || done === undefined) return { rows, created: [] }
            const mentions = done.kind === "bot-reply" ? yield* mentionsOfReply(messageId, done, body) : []
            if (!finished || quiet) return { rows, created: [] }
            const created = yield* tellMentioned(messageId, done, body, mentions)
            yield* pushQueue.message(messageId, done.kind)
            return { rows, created }
          }),
        )
        if (changed.length === 0) return
        // A Bot reply starts empty: its Inbox item shows the text it ended with.
        yield* sql`UPDATE inbox_items SET preview = ${body.slice(0, 140)} WHERE message_id = ${messageId}`
        const message = yield* view(messageId)
        yield* publishMessage(message.conversationId, message)
        for (const item of created) {
          yield* events.publish([item.personId], { _tag: "InboxCreated", item })
          const row = yield* message.channelId !== null
            ? Effect.succeed(null)
            : conversations.rowOf(item.personId, message.conversationId)
          if (row) yield* events.publish([item.personId], { _tag: "HomeRowUpserted", row })
        }
        if (!streaming) yield* fillPreview(changed[0]!.authorId, messageId, changed[0]!.linkUrl)
      }, Effect.orDie)

      const removeLinkPreview = Effect.fn("MessageService.removeLinkPreview")(
        function* (actor: PersonId, messageId: MessageId) {
          const { row } = yield* loadOwned(actor, messageId)
          if (row.authorId !== actor)
            return yield* new Forbidden({ message: "Only the author can remove a message's preview" })
          if (row.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
          yield* sql`UPDATE messages SET link_url = NULL, link_preview_off = true WHERE id = ${messageId}`
          const message = yield* view(messageId, actor)
          yield* publishMessage(message.conversationId, message)
          return message
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      return MessageService.of({
        send,
        republish: (messageId: MessageId) =>
          view(messageId).pipe(
            Effect.tap((m) => publishMessage(m.conversationId, m)),
            Effect.catchTag("SqlError", Effect.die),
          ),
        forward,
        edit,
        vote,
        closePoll,
        mark,
        delete: del,
        removeReported,
        deleteItem,
        shared,
        react,
        list,
        search,
        thread,
        receipts,
        conversationOf,
        setBody,
        removeLinkPreview,
        rename,
        setThreadTitleFromT3,
      })
    }),
  )
}
