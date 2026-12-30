import {
  type AgainstRules,
  Conflict,
  DEFAULT_FEED_PREFS,
  Forbidden,
  Invalid,
  isChannelAdmin,
  isReservedHandle,
  MAX_CHANNEL_TOPICS,
  MUTE_FOREVER,
  NotFound,
  type BotId,
  type Channel,
  type ChannelId,
  type ChannelLink,
  type ChannelPreview,
  type ChannelRole,
  type ChannelRow,
  type ChannelShowIn,
  type ChannelSubscriber,
  type ChannelTopic,
  type ConversationId,
  type FeedCursor,
  type FeedPrefs,
  type FolderId,
  type GroupId,
  type MemberId,
  type Message,
  type MessageId,
  type PersonId,
  type Photo,
  type SavedCursor,
  type SavedPost,
  type SectionId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient, type SqlError } from "effect/sql"
import { lockBots, requireEverywhere } from "../bots/kinds.ts"
import { channelsOff, OwnerSettingsRef } from "../config/ownerSettings.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { eraseConversation } from "../conversations/erase.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { GroupEvents } from "../groups/GroupEvents.ts"
import { PhotoStore, photoBytes, storedPhoto } from "../groups/PhotoStore.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "../messages/rows.ts"
import { notHidden } from "../messages/hides.ts"
import { publishInConversation } from "../messages/publish.ts"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
import { asMember, dedupe, newId, now, randomToken } from "../util.ts"
import { WordFilter } from "../safety/WordFilter.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { accessTo, audienceOf, loadChannels, topicFilter, type Access } from "./shared.ts"

/** The kinds of message a channel's list and unread counts show (not steps, approvals or notices). */
const POST_KINDS = ["text", "bot-reply", "bot-html"]
const PREVIEW_POSTS = 10
const MAX_SUBSCRIBERS_PAGE = 100

const uniqueViolation = <A, R>(self: Effect.Effect<A, SqlError.SqlError, R>, message: string) =>
  self.pipe(
    Effect.catchTag("SqlError", (e) =>
      e.reason._tag === "UniqueViolation" ? Effect.fail(new Conflict({ message })) : Effect.die(e),
    ),
  )

interface MemberDb {
  readonly channelId: string
  readonly role: ChannelRole
  readonly showIn: ChannelShowIn
  readonly topics: ReadonlyArray<string> | null
  readonly mutedUntil: number | null
  readonly joinedAt: number
}

/** Where a Channel's photo is in the PhotoStore. */
export const channelPhotoKey = (id: string) => `channels/${id}`

export class ChannelService extends Context.Service<
  ChannelService,
  {
    create(
      me: PersonId,
      input: {
        name: string
        handle: string | null
        about: string | null
        visibility: "public" | "private"
      },
    ): Effect.Effect<ChannelRow, Conflict | Invalid | Forbidden | AgainstRules>
    update(
      me: PersonId,
      input: {
        channelId: ChannelId
        name: string
        handle: string | null
        about: string | null
        visibility: "public" | "private"
        signPosts: boolean
        comments: boolean
      },
    ): Effect.Effect<Channel, NotFound | Forbidden | Invalid | Conflict | AgainstRules>
    setPhoto(
      me: PersonId,
      channelId: ChannelId,
      photo: Photo | null,
    ): Effect.Effect<Channel, NotFound | Forbidden | Invalid>
    photo(me: PersonId, channelId: ChannelId): Effect.Effect<Photo, NotFound>
    delete(me: PersonId, channelId: ChannelId): Effect.Effect<void, NotFound | Forbidden>
    setTopics(
      me: PersonId,
      channelId: ChannelId,
      topics: ReadonlyArray<ChannelTopic>,
    ): Effect.Effect<Channel, NotFound | Forbidden | Invalid>
    setPostTopic(
      me: PersonId,
      messageId: MessageId,
      topicId: string | null,
    ): Effect.Effect<Message, NotFound | Forbidden | Invalid>
    mine(me: PersonId): Effect.Effect<Array<ChannelRow>>
    get(me: PersonId, channelId: ChannelId): Effect.Effect<ChannelRow, NotFound | Forbidden>
    resolve(me: PersonId, handle: string): Effect.Effect<ChannelPreview, NotFound | Forbidden>
    previewInvite(me: PersonId, code: string): Effect.Effect<ChannelPreview, NotFound | Forbidden>
    join(
      me: PersonId,
      input: {
        channelId: ChannelId | null
        code: string | null
        showIn: ChannelShowIn
        topics: ReadonlyArray<string> | null
      },
    ): Effect.Effect<ChannelRow, NotFound | Invalid | Forbidden>
    leave(me: PersonId, channelId: ChannelId): Effect.Effect<void, NotFound | Forbidden>
    setMembership(
      me: PersonId,
      channelId: ChannelId,
      showIn: ChannelShowIn,
      topics: ReadonlyArray<string> | null,
    ): Effect.Effect<ChannelRow, NotFound | Invalid>
    mute(me: PersonId, channelId: ChannelId, until: number | null): Effect.Effect<void, NotFound | Invalid>
    inviteCode(me: PersonId, channelId: ChannelId): Effect.Effect<string, NotFound | Forbidden>
    resetInvite(me: PersonId, channelId: ChannelId): Effect.Effect<string, NotFound | Forbidden>
    subscribers(
      me: PersonId,
      channelId: ChannelId,
      before: number | null,
      limit: number,
    ): Effect.Effect<Array<ChannelSubscriber>, NotFound | Forbidden>
    setRole(
      me: PersonId,
      channelId: ChannelId,
      memberId: MemberId,
      role: "admin" | "subscriber",
    ): Effect.Effect<void, NotFound | Forbidden | Invalid>
    /** The owner only, to a person who subscribes; the old owner becomes a subscriber. Works while the server has Channels off. */
    transferOwnership(
      me: PersonId,
      channelId: ChannelId,
      personId: PersonId,
    ): Effect.Effect<ChannelRow, NotFound | Forbidden | Invalid>
    addBot(
      me: PersonId,
      channelId: ChannelId,
      botId: BotId,
    ): Effect.Effect<void, NotFound | Forbidden | Conflict | Invalid>
    remove(me: PersonId, channelId: ChannelId, memberId: MemberId): Effect.Effect<void, NotFound | Forbidden | Invalid>
    link(
      me: PersonId,
      input: {
        channelId: ChannelId
        groupId: GroupId
        sectionId: SectionId | null
        topicIds: ReadonlyArray<string> | null
      },
    ): Effect.Effect<ChannelLink, NotFound | Forbidden | Invalid>
    unlink(me: PersonId, channelId: ChannelId, groupId: GroupId): Effect.Effect<void, NotFound | Forbidden>
    links(
      me: PersonId,
      channelId: ChannelId,
    ): Effect.Effect<
      Array<{ groupId: GroupId; groupName: string; topicIds: ReadonlyArray<string> | null }>,
      NotFound | Forbidden
    >
    feedPosts(
      me: PersonId,
      folderId: FolderId | null,
      channelId: ChannelId | null,
      before: FeedCursor | null,
      limit: number,
    ): Effect.Effect<Array<Message>, NotFound>
    /** The posts I saved that I can still read, last saved first. */
    savedPosts(me: PersonId, before: SavedCursor | null, limit: number): Effect.Effect<Array<SavedPost>>
    /** The ids of every post in `savedPosts`, in the same order. */
    savedPostIds(me: PersonId): Effect.Effect<Array<MessageId>>
    setSavedPost(me: PersonId, messageId: MessageId, saved: boolean): Effect.Effect<void, NotFound | Forbidden>
    feedPrefs(me: PersonId): Effect.Effect<FeedPrefs>
    setFeedPrefs(me: PersonId, prefs: FeedPrefs): Effect.Effect<FeedPrefs>
    /**
     * A message of this conversation changed (called for channel conversations only): when a post did, everyone who
     * reads the channel gets their row again (last post, unread count).
     */
    changed(conversationId: ConversationId, post: boolean, except?: string | null): Effect.Effect<void>
    // By a decision about a report (specs/safety/REPORTS.md); whether that is allowed was asked.
    /** Gone for everyone, its owner too, until `reopen` with the same decision. */
    close(channelId: ChannelId, decisionId: string): Effect.Effect<void>
    reopen(channelId: ChannelId, decisionId: string): Effect.Effect<void>
  }
>()("@nawah/server/channels/ChannelService") {
  static readonly layer = Layer.effect(
    ChannelService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const events = yield* LiveEvents
      const conversations = yield* ConversationService
      const permissions = yield* GroupPermissions
      const groupEvents = yield* GroupEvents
      const store = yield* PhotoStore
      const { rules } = yield* OwnerSettingsRef
      const workspace = yield* Workspace
      const filter = yield* WordFilter
      /** Refuses when the server has no Channels; what is stored stays for when they are back. */
      const channelsOn = Effect.suspend(() => (rules.channels ? Effect.void : Effect.fail(channelsOff)))

      // ---- reading ---------------------------------------------------------------

      /** The member rows (subscribers and admins) of one person, with the newest followed post and the unread count. */
      const memberRows = Effect.fnUntraced(function* (me: string, ids: ReadonlyArray<string> | null) {
        const found = yield* sql<
          MemberDb & { conversationId: string; lastReadSeq: number; unread: number; lastPostId: string | null }
        >`
          SELECT cm.channel_id, cm.role, cm.show_in, cm.topics, cm.muted_until, cm.joined_at, ch.conversation_id,
            COALESCE(p.last_read_seq, 0) AS last_read_seq,
            (SELECT count(*)::int FROM messages m
              WHERE m.conversation_id = ch.conversation_id AND m.thread_root_id IS NULL AND m.deleted_at IS NULL AND ${notHidden(sql, me)}
                AND m.kind IN ${sql.in(POST_KINDS)} AND m.seq > COALESCE(p.last_read_seq, 0)
                AND (cm.topics IS NULL OR cardinality(m.tags) = 0 OR m.tags[1] IN (SELECT jsonb_array_elements_text(cm.topics)))) AS unread,
            (SELECT m.id FROM messages m
              WHERE m.conversation_id = ch.conversation_id AND m.thread_root_id IS NULL AND m.deleted_at IS NULL AND ${notHidden(sql, me)}
                AND m.kind IN ${sql.in(POST_KINDS)}
                AND (cm.topics IS NULL OR cardinality(m.tags) = 0 OR m.tags[1] IN (SELECT jsonb_array_elements_text(cm.topics)))
              ORDER BY m.seq DESC LIMIT 1) AS last_post_id
          FROM channel_members cm JOIN channels ch ON ch.id = cm.channel_id
          LEFT JOIN participants p ON p.conversation_id = ch.conversation_id AND p.member_id = cm.member_id
          WHERE cm.member_id = ${me} ${ids === null ? sql`` : sql`AND ${sql.in("cm.channel_id", ids)}`}
          ORDER BY ch.created_at DESC`
        const chans = yield* loadChannels(
          sql,
          found.map((f) => f.channelId),
        )
        const lastIds = found.flatMap((f) => (f.lastPostId ? [f.lastPostId] : []))
        const posts = new Map<string, Message>()
        if (lastIds.length > 0) {
          const rows = yield* sql<MessageRow>`
            SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE ${sql.in("m.id", lastIds)}`
          for (const m of yield* loadMessages(sql, rows, me)) posts.set(m.id, m)
        }
        return found.flatMap((f): Array<ChannelRow> => {
          const channel = chans.get(f.channelId)
          if (!channel) return []
          return [
            {
              channel,
              membership: {
                role: f.role,
                showIn: f.showIn,
                topics: f.topics,
                mutedUntil: f.mutedUntil !== null && f.mutedUntil > Date.now() ? f.mutedUntil : f.mutedUntil,
                joinedAt: f.joinedAt,
              },
              lastPost: f.lastPostId ? (posts.get(f.lastPostId) ?? null) : null,
              unreadPosts: f.unread,
              lastReadSeq: f.lastReadSeq,
            },
          ]
        })
      })

      /** A channel I read without subscribing (a public preview, or through a Group): what I may see of it. */
      const readerRow = Effect.fnUntraced(function* (me: string, access: Access, channel: Channel) {
        const [mark] = yield* sql<{ lastReadSeq: number }>`
          SELECT last_read_seq FROM participants WHERE conversation_id = ${channel.conversationId} AND member_id = ${me}`
        const [last] = yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m
          WHERE m.conversation_id = ${channel.conversationId} AND m.thread_root_id IS NULL AND m.deleted_at IS NULL AND ${notHidden(sql, me)}
            AND m.kind IN ${sql.in(POST_KINDS)} AND ${topicFilter(sql, access)}
          ORDER BY m.seq DESC LIMIT 1`
        const [lastPost] = last ? yield* loadMessages(sql, [last], me) : []
        return {
          channel,
          membership: null,
          lastPost: lastPost ?? null,
          unreadPosts: 0,
          lastReadSeq: mark?.lastReadSeq ?? 0,
        } satisfies ChannelRow
      })

      /** The row of one channel as `me` sees it; NotFound when they can't read it. */
      const rowFor = Effect.fnUntraced(function* (me: string, channelId: string) {
        const access = yield* accessTo(sql, channelId, me)
        if (!access?.canRead) return yield* new NotFound({ what: "channel", id: channelId })
        if (access.role !== null) {
          const [row] = yield* memberRows(me, [channelId])
          if (row) return row
        }
        const channel = (yield* loadChannels(sql, [channelId])).get(channelId)
        if (!channel) return yield* new NotFound({ what: "channel", id: channelId })
        return yield* readerRow(me, access, channel)
      })

      const push = Effect.fnUntraced(function* (persons: ReadonlyArray<PersonId>, channelId: string) {
        if (!rules.channels) return
        yield* Effect.forEach(
          dedupe(persons),
          (p) =>
            rowFor(p, channelId).pipe(
              Effect.flatMap((row) => events.publish([p], { _tag: "ChannelUpserted", row })),
              Effect.catchTag("NotFound", () => Effect.void),
            ),
          { concurrency: 8, discard: true },
        )
      })

      const pushAudience = Effect.fnUntraced(function* (channelId: string, except: string | null = null) {
        const a = yield* audienceOf(sql, channelId)
        yield* push(
          a.people.map((p) => p.person).filter((p) => p !== except),
          channelId,
        )
      })

      const linkedGroups = (channelId: string) =>
        sql<{ groupId: string }>`SELECT group_id FROM channel_links WHERE channel_id = ${channelId}`.pipe(
          Effect.map((rows) => rows.map((r) => r.groupId as GroupId)),
        )

      /** A channel's Groups see its new name, photo and topics. */
      const publishToGroups = Effect.fnUntraced(function* (channelId: string) {
        yield* Effect.forEach(yield* linkedGroups(channelId), (g) => groupEvents.publish(g), { discard: true })
      })

      /** The channel's admin access, or the error a request without it gets (NotFound when it can't even read it). */
      const requireAdmin = Effect.fnUntraced(function* (me: string, channelId: string, owner = false) {
        const access = yield* accessTo(sql, channelId, me)
        if (!access?.canRead) return yield* new NotFound({ what: "channel", id: channelId })
        if (owner ? access.role !== "owner" : !access.admin)
          return yield* new Forbidden({
            message: owner ? "Only the channel's owner can do this" : "Only the channel's admins can do this",
          })
        return access
      })

      const handleFree = Effect.fnUntraced(function* (handle: string, exceptChannel: string | null) {
        // A channel that has a reserved one from before keeps it.
        if (
          isReservedHandle(handle) &&
          (yield* sql`SELECT 1 FROM channels WHERE id = ${exceptChannel} AND handle = ${handle}`).length === 0
        )
          return false
        const taken = yield* sql`
          SELECT 1 FROM accounts WHERE handle = ${handle}
          UNION ALL SELECT 1 FROM channels WHERE handle = ${handle} AND id IS DISTINCT FROM ${exceptChannel}`
        return taken.length === 0
      })

      // ---- creating and changing ----------------------------------------------------

      const create = Effect.fn("ChannelService.create")(function* (
        me: PersonId,
        input: { name: string; handle: string | null; about: string | null; visibility: "public" | "private" },
      ) {
        yield* channelsOn
        if (input.visibility === "public" && input.handle === null)
          return yield* new Invalid({ message: "A public channel needs a handle" })
        if (input.handle !== null && !(yield* handleFree(input.handle, null).pipe(Effect.orDie)))
          return yield* new Conflict({ message: "That handle is taken" })
        if (input.visibility === "public") yield* filter.check([input.name, input.handle, input.about])
        const t = yield* now
        const id = newId("ch")
        const conversationId = newId("c")
        yield* uniqueViolation(
          sql.withTransaction(
            Effect.gen(function* () {
              yield* sql`INSERT INTO conversations (id, kind, channel_id, created_at) VALUES (${conversationId}, 'channel', ${id}, ${t})`
              yield* sql`
                INSERT INTO channels (id, conversation_id, name, handle, about, visibility, created_at)
                VALUES (${id}, ${conversationId}, ${input.name}, ${input.handle}, ${input.about}, ${input.visibility}, ${t})`
              yield* sql`
                INSERT INTO channel_members (channel_id, member_id, role, show_in, joined_at)
                VALUES (${id}, ${me}, 'owner', 'both', ${t})`
              yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES (${conversationId}, ${me})`
            }),
          ),
          "That handle is taken",
        )
        const row = yield* rowFor(me, id).pipe(Effect.orDie)
        yield* events.publish([me], { _tag: "ChannelUpserted", row })
        return row
      })

      const update = Effect.fn("ChannelService.update")(
        function* (
          me: PersonId,
          input: {
            channelId: ChannelId
            name: string
            handle: string | null
            about: string | null
            visibility: "public" | "private"
            signPosts: boolean
            comments: boolean
          },
        ) {
          yield* requireAdmin(me, input.channelId)
          if (input.visibility === "public" && input.handle === null)
            return yield* new Invalid({ message: "A public channel needs a handle" })
          if (input.handle !== null && !(yield* handleFree(input.handle, input.channelId).pipe(Effect.orDie)))
            return yield* new Conflict({ message: "That handle is taken" })
          if (input.visibility === "public") {
            const was = (yield* loadChannels(sql, [input.channelId]).pipe(Effect.orDie)).get(input.channelId)
            // All of it when it turns public, else only what changes: old words don't stop turning comments off.
            const old = was?.visibility === "public" ? [was.name, was.handle, was.about] : []
            yield* filter.check([input.name, input.handle, input.about].filter((x) => !old.includes(x)))
          }
          yield* uniqueViolation(
            sql`
            UPDATE channels SET name = ${input.name}, handle = ${input.handle}, about = ${input.about},
              visibility = ${input.visibility}, sign_posts = ${input.signPosts}, comments = ${input.comments}
            WHERE id = ${input.channelId}`,
            "That handle is taken",
          )
          yield* pushAudience(input.channelId).pipe(Effect.orDie)
          yield* publishToGroups(input.channelId).pipe(Effect.orDie)
          return (yield* loadChannels(sql, [input.channelId]).pipe(Effect.orDie)).get(input.channelId)!
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const setPhoto = Effect.fn("ChannelService.setPhoto")(
        function* (me: PersonId, channelId: ChannelId, photo: Photo | null) {
          yield* requireAdmin(me, channelId)
          if (photo === null) {
            yield* store.remove(channelPhotoKey(channelId))
            yield* sql`UPDATE channels SET photo_updated_at = NULL WHERE id = ${channelId}`.pipe(Effect.orDie)
          } else {
            const bytes = yield* photoBytes(store, photo, "Channel photos need a bucket (S3_*)")
            yield* store.put(channelPhotoKey(channelId), bytes)
            const t = yield* now
            // Strictly increasing: clients cache the photo by this value.
            yield* sql`UPDATE channels SET photo_updated_at = GREATEST(COALESCE(photo_updated_at, 0) + 1, ${t}) WHERE id = ${channelId}`.pipe(
              Effect.orDie,
            )
          }
          yield* pushAudience(channelId).pipe(Effect.orDie)
          yield* publishToGroups(channelId).pipe(Effect.orDie)
          return (yield* loadChannels(sql, [channelId]).pipe(Effect.orDie)).get(channelId)!
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const photo = Effect.fn("ChannelService.photo")(function* (me: PersonId, channelId: ChannelId) {
        const access = yield* accessTo(sql, channelId, me).pipe(Effect.orDie)
        if (!access?.canRead) return yield* new NotFound({ what: "channel", id: channelId })
        const [ch] = yield* sql<{ photoUpdatedAt: number | null }>`
          SELECT photo_updated_at FROM channels WHERE id = ${channelId}`.pipe(Effect.orDie)
        const found = ch?.photoUpdatedAt == null ? null : yield* storedPhoto(store, channelPhotoKey(channelId))
        if (!found) return yield* new NotFound({ what: "photo", id: channelId })
        return found
      })

      const del = Effect.fn("ChannelService.delete")(
        function* (me: PersonId, channelId: ChannelId) {
          yield* requireAdmin(me, channelId, true)
          const audience = yield* audienceOf(sql, channelId).pipe(Effect.orDie)
          const groups = yield* linkedGroups(channelId).pipe(Effect.orDie)
          const [ch] = yield* sql<{
            conversationId: string
          }>`SELECT conversation_id FROM channels WHERE id = ${channelId}`.pipe(Effect.orDie)
          // The conversation takes the channel, its members, links and every message with it. The photo last: when the
          // store fails, the channel is still there to delete again.
          yield* sql
            .withTransaction(
              Effect.andThen(eraseConversation(ch!.conversationId), store.remove(channelPhotoKey(channelId))),
            )
            .pipe(Effect.orDie, Effect.provideService(SqlClient.SqlClient, sql))
          yield* events.publish(
            audience.people.map((p) => p.person),
            { _tag: "ChannelRemoved", channelId },
          )
          yield* Effect.forEach(groups, (g) => groupEvents.publish(g), { discard: true })
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      /**
       * Closed: nobody is in it and it is private, so everything that asks who may read it says no, as for a deleted
       * Group. Its rows wait in `parked_channels`.
       */
      const close = Effect.fn("ChannelService.close")(function* (channelId: ChannelId, decisionId: string) {
        const audience = yield* audienceOf(sql, channelId)
        const groups = yield* linkedGroups(channelId)
        const closed = yield* sql.withTransaction(
          Effect.gen(function* () {
            const [ch] = yield* sql<{ conversationId: string }>`
              SELECT conversation_id FROM channels WHERE id = ${channelId} FOR UPDATE`
            const [parked] = yield* sql`SELECT 1 FROM parked_channels WHERE channel_id = ${channelId}`
            if (!ch || parked) return false
            yield* sql`
              INSERT INTO parked_channels SELECT id, ${decisionId}, 'channels',
                jsonb_build_object('visibility', visibility, 'invite_code', invite_code) FROM channels WHERE id = ${channelId}`
            for (const table of ["channel_members", "channel_links"] as const)
              yield* sql`
                WITH gone AS (DELETE FROM ${sql(table)} WHERE channel_id = ${channelId} RETURNING *)
                INSERT INTO parked_channels SELECT ${channelId}, ${decisionId}, ${table}, to_jsonb(gone) FROM gone`
            yield* sql`
              WITH gone AS (DELETE FROM participants WHERE conversation_id = ${ch.conversationId} RETURNING *)
              INSERT INTO parked_channels SELECT ${channelId}, ${decisionId}, 'participants', to_jsonb(gone) FROM gone`
            // It keeps its handle, so nobody can take its name while it is closed.
            yield* sql`UPDATE channels SET visibility = 'private', invite_code = NULL WHERE id = ${channelId}`
            return true
          }),
        )
        if (!closed) return
        yield* events.publish(
          audience.people.map((p) => p.person),
          { _tag: "ChannelRemoved", channelId },
        )
        yield* Effect.forEach(groups, (g) => groupEvents.publish(g), { discard: true })
      }, Effect.orDie)

      const reopen = Effect.fn("ChannelService.reopen")(function* (channelId: ChannelId, decisionId: string) {
        const mine = sql`x.channel_id = ${channelId} AND x.decision_id = ${decisionId}`
        const back = yield* sql.withTransaction(
          Effect.gen(function* () {
            const was = yield* sql`
              UPDATE channels c SET visibility = x.data ->> 'visibility', invite_code = x.data ->> 'invite_code'
              FROM parked_channels x WHERE c.id = x.channel_id AND x.source = 'channels' AND ${mine} RETURNING c.id`
            if (was.length === 0) return false
            // Without the accounts and Groups that are gone since.
            for (const table of ["channel_members", "participants"] as const)
              yield* sql`
                INSERT INTO ${sql(table)} SELECT r.* FROM parked_channels x
                  CROSS JOIN LATERAL jsonb_populate_record(NULL::${sql(table)}, x.data) r
                  JOIN accounts a ON a.id = r.member_id
                WHERE x.source = ${table} AND ${mine} ON CONFLICT DO NOTHING`
            yield* sql`
              INSERT INTO channel_links SELECT r.* FROM parked_channels x
                CROSS JOIN LATERAL jsonb_populate_record(NULL::channel_links, x.data) r JOIN groups g ON g.id = r.group_id
                LEFT JOIN sections s ON s.id = r.section_id
              WHERE x.source = 'channel_links' AND (r.section_id IS NULL OR s.id IS NOT NULL) AND ${mine}
              ON CONFLICT DO NOTHING`
            yield* sql`DELETE FROM parked_channels x WHERE ${mine}`
            return true
          }),
        )
        if (!back) return
        yield* pushAudience(channelId)
        yield* publishToGroups(channelId)
      }, Effect.orDie)

      const setTopics = Effect.fn("ChannelService.setTopics")(
        function* (me: PersonId, channelId: ChannelId, topics: ReadonlyArray<ChannelTopic>) {
          yield* requireAdmin(me, channelId)
          const ids = topics.map((t) => t.id)
          if (new Set(ids).size !== ids.length || topics.length > MAX_CHANNEL_TOPICS)
            return yield* new Invalid({ message: "Topics need different ids, at most " + MAX_CHANNEL_TOPICS })
          if (new Set(topics.map((t) => t.name.toLowerCase())).size !== topics.length)
            return yield* new Invalid({ message: "Two topics can't share a name" })
          const [was] = yield* sql<{ conversationId: string; topics: ReadonlyArray<ChannelTopic> }>`
          SELECT conversation_id, topics FROM channels WHERE id = ${channelId}`.pipe(Effect.orDie)
          const removed = was!.topics.map((t) => t.id).filter((id) => !ids.includes(id))
          const affected = yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`UPDATE channels SET topics = ${JSON.stringify(topics)}::jsonb WHERE id = ${channelId}`
                if (removed.length === 0) return [] as Array<{ id: string }>
                // A removed topic leaves its posts without one, and drops out of followed and linked topic lists.
                const hit = yield* sql<{ id: string }>`
                UPDATE messages SET tags = '{}' WHERE conversation_id = ${was!.conversationId}
                  AND thread_root_id IS NULL AND tags[1] IN ${sql.in(removed)} RETURNING id`
                yield* sql`
                UPDATE channel_members SET topics = COALESCE((
                  SELECT jsonb_agg(t) FROM jsonb_array_elements_text(topics) t WHERE t NOT IN ${sql.in(removed)}), '[]'::jsonb)
                WHERE channel_id = ${channelId} AND topics IS NOT NULL`
                yield* sql`
                UPDATE channel_links SET topic_ids = COALESCE((
                  SELECT jsonb_agg(t) FROM jsonb_array_elements_text(topic_ids) t WHERE t NOT IN ${sql.in(removed)}), '[]'::jsonb)
                WHERE channel_id = ${channelId} AND topic_ids IS NOT NULL`
                return hit
              }),
            )
            .pipe(Effect.orDie)
          for (const post of affected.slice(0, 500)) {
            const [row] =
              yield* sql<MessageRow>`SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.id = ${post.id}`.pipe(
                Effect.orDie,
              )
            const [message] = yield* loadMessages(sql, [row!], null).pipe(Effect.orDie)
            yield* publishInConversation(sql, events, was!.conversationId, Effect.succeed([]), message!)
          }
          yield* pushAudience(channelId).pipe(Effect.orDie)
          yield* publishToGroups(channelId).pipe(Effect.orDie)
          return (yield* loadChannels(sql, [channelId]).pipe(Effect.orDie)).get(channelId)!
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const setPostTopic = Effect.fn("ChannelService.setPostTopic")(
        function* (me: PersonId, messageId: MessageId, topicId: string | null) {
          const [m] = yield* sql<{ conversationId: string; threadRootId: string | null; deletedAt: number | null }>`
          SELECT conversation_id, thread_root_id, deleted_at FROM messages WHERE id = ${messageId}`.pipe(Effect.orDie)
          if (!m) return yield* new NotFound({ what: "message", id: messageId })
          const [c] = yield* sql<{ channelId: string | null }>`
          SELECT channel_id FROM conversations WHERE id = ${m.conversationId} AND kind = 'channel'`.pipe(Effect.orDie)
          if (!c?.channelId) return yield* new Invalid({ message: "Only a channel post has a topic" })
          yield* requireAdmin(me, c.channelId)
          if (m.threadRootId !== null) return yield* new Invalid({ message: "Only a post has a topic" })
          if (m.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
          if (topicId !== null) {
            const [ch] = yield* sql<{
              topics: ReadonlyArray<ChannelTopic>
            }>`SELECT topics FROM channels WHERE id = ${c.channelId}`.pipe(Effect.orDie)
            if (!ch?.topics.some((t) => t.id === topicId))
              return yield* new Invalid({ message: "Pick one of the channel's topics" })
          }
          yield* sql`UPDATE messages SET tags = ${topicId === null ? [] : [topicId]}::text[] WHERE id = ${messageId}`.pipe(
            Effect.orDie,
          )
          const [row] =
            yield* sql<MessageRow>`SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.id = ${messageId}`.pipe(
              Effect.orDie,
            )
          const [real] = yield* loadMessages(sql, [row!], null).pipe(Effect.orDie)
          yield* publishInConversation(sql, events, m.conversationId, Effect.succeed([]), real!)
          yield* pushAudience(c.channelId).pipe(Effect.orDie)
          return (yield* loadMessages(sql, [row!], me).pipe(Effect.orDie))[0]!
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      // ---- lists, previews, joining -----------------------------------------------------

      const mine = Effect.fn("ChannelService.mine")(function* (me: PersonId) {
        if (!rules.channels) return []
        return yield* memberRows(me, null)
      }, Effect.orDie)

      const get = Effect.fn("ChannelService.get")(
        function* (me: PersonId, channelId: ChannelId) {
          yield* channelsOn
          return yield* rowFor(me, channelId)
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const preview = Effect.fnUntraced(function* (me: string, channelId: string, withPosts: boolean) {
        const channel = (yield* loadChannels(sql, [channelId])).get(channelId)!
        const posts = withPosts
          ? yield* sql<MessageRow>`
              SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m
              WHERE m.conversation_id = ${channel.conversationId} AND m.thread_root_id IS NULL AND m.deleted_at IS NULL AND ${notHidden(sql, me)}
                AND m.kind IN ${sql.in(POST_KINDS)}
              ORDER BY m.seq DESC LIMIT ${PREVIEW_POSTS}`.pipe(
              Effect.flatMap((rows) => loadMessages(sql, [...rows].reverse(), me)),
            )
          : []
        return { channel, posts } satisfies ChannelPreview
      })

      const resolve = Effect.fn("ChannelService.resolve")(
        function* (me: PersonId, handle: string) {
          yield* channelsOn
          const [ch] = yield* sql<{
            id: string
          }>`SELECT id FROM channels WHERE handle = ${handle} AND visibility = 'public'`
          if (!ch) return yield* new NotFound({ what: "channel", id: handle })
          return yield* preview(me, ch.id, true)
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const previewInvite = Effect.fn("ChannelService.previewInvite")(
        function* (me: PersonId, code: string) {
          yield* channelsOn
          const [ch] = yield* sql<{
            id: string
            visibility: string
          }>`SELECT id, visibility FROM channels WHERE invite_code = ${code}`
          if (!ch) return yield* new NotFound({ what: "channel invite", id: code })
          return yield* preview(me, ch.id, ch.visibility === "public")
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const checkTopics = Effect.fnUntraced(function* (channelId: string, topics: ReadonlyArray<string> | null) {
        if (topics === null) return
        const [ch] = yield* sql<{
          topics: ReadonlyArray<ChannelTopic>
        }>`SELECT topics FROM channels WHERE id = ${channelId}`
        const known = new Set((ch?.topics ?? []).map((t) => t.id))
        if (new Set(topics).size !== topics.length || !topics.every((t) => known.has(t)))
          return yield* new Invalid({ message: "Pick topics of this channel" })
      })

      const join = Effect.fn("ChannelService.join")(
        function* (
          me: PersonId,
          input: {
            channelId: ChannelId | null
            code: string | null
            showIn: ChannelShowIn
            topics: ReadonlyArray<string> | null
          },
        ) {
          yield* channelsOn
          if (input.channelId === null && input.code === null)
            return yield* new Invalid({ message: "Name a channel or an invite code" })
          const [ch] =
            input.code !== null
              ? yield* sql<{ id: string; conversationId: string; visibility: string }>`
                SELECT id, conversation_id, visibility FROM channels WHERE invite_code = ${input.code}`
              : yield* sql<{ id: string; conversationId: string; visibility: string }>`
                SELECT id, conversation_id, visibility FROM channels WHERE id = ${input.channelId}`
          const [member] = ch
            ? yield* sql`SELECT 1 FROM channel_members WHERE channel_id = ${ch.id} AND member_id = ${me}`
            : []
          // Without a code a private channel is invisible; with a code anyone gets in.
          if (!ch || (input.code === null && ch.visibility !== "public" && !member))
            return yield* new NotFound({ what: "channel", id: input.code ?? input.channelId ?? "" })
          yield* checkTopics(ch.id, input.topics)
          const t = yield* now
          yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`
                INSERT INTO channel_members (channel_id, member_id, role, show_in, topics, joined_at)
                VALUES (${ch.id}, ${me}, 'subscriber', ${input.showIn}, ${input.topics === null ? null : JSON.stringify(input.topics)}::jsonb, ${t})
                ON CONFLICT (channel_id, member_id) DO UPDATE SET show_in = EXCLUDED.show_in, topics = EXCLUDED.topics`
                // A new subscriber starts at the newest post: the history is not unread. A read mark from before stays.
                yield* sql`
                INSERT INTO participants (conversation_id, member_id, last_read_seq, last_delivered_seq)
                SELECT ${ch.conversationId}, ${me}, c.last_seq, c.last_seq FROM conversations c WHERE c.id = ${ch.conversationId}
                ON CONFLICT DO NOTHING`
              }),
            )
            .pipe(Effect.orDie)
          const row = yield* rowFor(me, ch.id).pipe(Effect.orDie)
          yield* events.publish([me], { _tag: "ChannelUpserted", row })
          return row
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const requireMember = Effect.fnUntraced(function* (me: string, channelId: string) {
        const [m] = yield* sql<{ role: ChannelRole; conversationId: string }>`
          SELECT cm.role, ch.conversation_id FROM channel_members cm JOIN channels ch ON ch.id = cm.channel_id
          WHERE cm.channel_id = ${channelId} AND cm.member_id = ${me}`
        if (!m) return yield* new NotFound({ what: "channel", id: channelId })
        return m
      })

      const leave = Effect.fn("ChannelService.leave")(
        function* (me: PersonId, channelId: ChannelId) {
          const m = yield* requireMember(me, channelId)
          if (m.role === "owner")
            return yield* new Forbidden({ message: "The owner can't leave: delete the channel instead" })
          yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`DELETE FROM channel_members WHERE channel_id = ${channelId} AND member_id = ${me}`
                yield* sql`DELETE FROM participants WHERE conversation_id = ${m.conversationId} AND member_id = ${me}`
              }),
            )
            .pipe(Effect.orDie)
          yield* events.publish([me], { _tag: "ChannelRemoved", channelId })
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const setMembership = Effect.fn("ChannelService.setMembership")(
        function* (me: PersonId, channelId: ChannelId, showIn: ChannelShowIn, topics: ReadonlyArray<string> | null) {
          yield* requireMember(me, channelId)
          yield* checkTopics(channelId, topics)
          yield* sql`
          UPDATE channel_members SET show_in = ${showIn}, topics = ${topics === null ? null : JSON.stringify(topics)}::jsonb
          WHERE channel_id = ${channelId} AND member_id = ${me}`
          const row = yield* rowFor(me, channelId).pipe(Effect.orDie)
          yield* events.publish([me], { _tag: "ChannelUpserted", row })
          return row
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const mute = Effect.fn("ChannelService.mute")(
        function* (me: PersonId, channelId: ChannelId, until: number | null) {
          yield* requireMember(me, channelId)
          if (until !== null && until !== MUTE_FOREVER && !(until > (yield* now)))
            return yield* new Invalid({ message: "Mute until a time in the future" })
          yield* sql`UPDATE channel_members SET muted_until = ${until} WHERE channel_id = ${channelId} AND member_id = ${me}`
          const row = yield* rowFor(me, channelId).pipe(Effect.orDie)
          yield* events.publish([me], { _tag: "ChannelUpserted", row })
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      // ---- invites, people -------------------------------------------------------------

      const inviteCode = Effect.fn("ChannelService.inviteCode")(
        function* (me: PersonId, channelId: ChannelId) {
          yield* requireAdmin(me, channelId)
          const [ch] = yield* sql<{
            inviteCode: string | null
          }>`SELECT invite_code FROM channels WHERE id = ${channelId}`
          if (ch?.inviteCode) return ch.inviteCode
          const code = randomToken().slice(0, 16)
          // Two first calls at once: the one that lost reads the winner's code.
          yield* sql`UPDATE channels SET invite_code = ${code} WHERE id = ${channelId} AND invite_code IS NULL`
          const [now_] = yield* sql<{ inviteCode: string }>`SELECT invite_code FROM channels WHERE id = ${channelId}`
          return now_!.inviteCode
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const resetInvite = Effect.fn("ChannelService.resetInvite")(
        function* (me: PersonId, channelId: ChannelId) {
          yield* requireAdmin(me, channelId)
          const code = randomToken().slice(0, 16)
          yield* sql`UPDATE channels SET invite_code = ${code} WHERE id = ${channelId}`
          return code
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const subscribers = Effect.fn("ChannelService.subscribers")(
        function* (me: PersonId, channelId: ChannelId, before: number | null, limit: number) {
          yield* requireAdmin(me, channelId)
          // Admins come first on the first page, then subscribers newest first; later pages are subscribers only.
          const rows = yield* sql<{ memberId: string; role: ChannelRole; joinedAt: number }>`
          SELECT member_id, role, joined_at FROM channel_members
          WHERE channel_id = ${channelId}
            AND ${before === null ? sql`TRUE` : sql`role = 'subscriber' AND joined_at < ${before}`}
          ORDER BY (role = 'subscriber'), joined_at DESC, member_id LIMIT ${Math.min(limit, MAX_SUBSCRIBERS_PAGE)}`
          const members = yield* conversations.membersOf(
            rows.map((r) => r.memberId),
            me,
          )
          return rows.map((r): ChannelSubscriber => ({
            memberId: asMember(r.memberId),
            role: r.role,
            joinedAt: r.joinedAt,
            person: members.people.find((p) => p.person.id === r.memberId) ?? null,
            bot: members.bots.find((b) => b.bot.id === r.memberId) ?? null,
          }))
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const setRole = Effect.fn("ChannelService.setRole")(
        function* (me: PersonId, channelId: ChannelId, memberId: MemberId, role: "admin" | "subscriber") {
          yield* requireAdmin(me, channelId, true)
          const [target] = yield* sql<{ role: ChannelRole }>`
          SELECT role FROM channel_members WHERE channel_id = ${channelId} AND member_id = ${memberId}`
          if (!target) return yield* new NotFound({ what: "subscriber", id: memberId })
          if (target.role === "owner") return yield* new Invalid({ message: "The owner keeps the channel" })
          if (role === "subscriber" && memberId.startsWith("b_"))
            return yield* new Invalid({ message: "A Bot is an admin or nothing: remove it instead" })
          yield* sql`UPDATE channel_members SET role = ${role} WHERE channel_id = ${channelId} AND member_id = ${memberId}`
          if (memberId.startsWith("p_")) yield* push([memberId as unknown as PersonId], channelId)
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const transferOwnership = Effect.fn("ChannelService.transferOwnership")(function* (
        me: PersonId,
        channelId: ChannelId,
        personId: PersonId,
      ) {
        yield* requireAdmin(me, channelId, true).pipe(Effect.catchTag("SqlError", Effect.die))
        if (personId === me) return yield* new Invalid({ message: "You already own this Channel" })
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`SELECT 1 FROM channels WHERE id = ${channelId} FOR UPDATE`
              // Held: whoever is deleting their account right now can't get it.
              const target = yield* sql`
                SELECT 1 FROM people JOIN channel_members cm ON cm.member_id = people.id AND cm.channel_id = ${channelId}
                WHERE people.id = ${personId} FOR KEY SHARE OF people`
              if (target.length === 0) return yield* new NotFound({ what: "subscriber", id: personId })
              // One owner at a time (`channel_members_one_owner`): first the old one steps down.
              const was = yield* sql`
                UPDATE channel_members SET role = 'subscriber'
                WHERE channel_id = ${channelId} AND member_id = ${me} AND role = 'owner' RETURNING member_id`
              if (was.length === 0) return yield* new Forbidden({ message: "Only the channel's owner can do this" })
              yield* sql`
                UPDATE channel_members SET role = 'owner' WHERE channel_id = ${channelId} AND member_id = ${personId}`
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* push([me, personId], channelId).pipe(Effect.orDie)
        return yield* rowFor(me, channelId).pipe(Effect.catchTag("SqlError", Effect.die))
      })

      const addBot = Effect.fn("ChannelService.addBot")(
        function* (me: PersonId, channelId: ChannelId, botId: BotId) {
          yield* channelsOn
          yield* requireAdmin(me, channelId, true)
          const [bot] = yield* sql<{ ownerId: string }>`SELECT owner_id FROM bots WHERE id = ${botId}`
          if (!bot) return yield* new NotFound({ what: "bot", id: botId })
          if (bot.ownerId !== me) return yield* new Forbidden({ message: "You can add your own Bots only" })
          const [ch] = yield* sql<{
            conversationId: string
          }>`SELECT conversation_id FROM channels WHERE id = ${channelId}`
          const t = yield* now
          const added = yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* lockBots(sql, me)
                yield* requireEverywhere(sql, botId, "channel")
                const inserted = yield* sql`
                INSERT INTO channel_members (channel_id, member_id, role, show_in, joined_at)
                VALUES (${channelId}, ${botId}, 'admin', 'chats', ${t}) ON CONFLICT DO NOTHING RETURNING member_id`
                yield* sql`
                INSERT INTO participants (conversation_id, member_id, last_read_seq, last_delivered_seq)
                SELECT ${ch!.conversationId}, ${botId}, c.last_seq, c.last_seq FROM conversations c WHERE c.id = ${ch!.conversationId}
                ON CONFLICT DO NOTHING`
                return inserted.length > 0
              }),
            )
            .pipe(Effect.catchTag("SqlError", Effect.die))
          if (!added) return yield* new Conflict({ message: "That Bot is already in this channel" })
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const remove = Effect.fn("ChannelService.remove")(
        function* (me: PersonId, channelId: ChannelId, memberId: MemberId) {
          const access = yield* requireAdmin(me, channelId)
          const [target] = yield* sql<{ role: ChannelRole; conversationId: string }>`
          SELECT cm.role, ch.conversation_id FROM channel_members cm JOIN channels ch ON ch.id = cm.channel_id
          WHERE cm.channel_id = ${channelId} AND cm.member_id = ${memberId}`
          if (!target) return yield* new NotFound({ what: "subscriber", id: memberId })
          if ((memberId as string) === me) return yield* new Invalid({ message: "Leave the channel instead" })
          if (target.role === "owner") return yield* new Forbidden({ message: "The owner can't be removed" })
          if (isChannelAdmin(target.role) && access.role !== "owner")
            return yield* new Forbidden({ message: "Only the owner removes an admin" })
          yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`DELETE FROM channel_members WHERE channel_id = ${channelId} AND member_id = ${memberId}`
                yield* sql`DELETE FROM participants WHERE conversation_id = ${target.conversationId} AND member_id = ${memberId}`
              }),
            )
            .pipe(Effect.orDie)
          if (memberId.startsWith("p_"))
            yield* events.publish([memberId as unknown as PersonId], { _tag: "ChannelRemoved", channelId })
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      // ---- Group links ------------------------------------------------------------------

      const link = Effect.fn("ChannelService.link")(
        function* (
          me: PersonId,
          input: {
            channelId: ChannelId
            groupId: GroupId
            sectionId: SectionId | null
            topicIds: ReadonlyArray<string> | null
          },
        ) {
          yield* channelsOn
          yield* permissions.require(inGroup(input.groupId), me, "ManageRooms")
          const access = yield* accessTo(sql, input.channelId, me)
          if (!access?.canRead) return yield* new NotFound({ what: "channel", id: input.channelId })
          const [ch] = yield* sql<{ visibility: string }>`SELECT visibility FROM channels WHERE id = ${input.channelId}`
          if (ch!.visibility === "private" && !access.admin)
            return yield* new Forbidden({ message: "Only the channel's admins can link a private channel" })
          yield* checkTopics(input.channelId, input.topicIds)
          if (input.sectionId !== null) {
            const [s] = yield* sql`SELECT 1 FROM sections WHERE id = ${input.sectionId} AND group_id = ${input.groupId}`
            if (!s) return yield* new Invalid({ message: "That section isn't in this Group" })
          }
          yield* sql`
          INSERT INTO channel_links (channel_id, group_id, section_id, position, topic_ids, linked_by)
          VALUES (${input.channelId}, ${input.groupId}, ${input.sectionId},
            (SELECT COALESCE(max(position), 0) + 1 FROM channel_links WHERE group_id = ${input.groupId}),
            ${input.topicIds === null ? null : JSON.stringify(input.topicIds)}::jsonb, ${me})
          ON CONFLICT (channel_id, group_id) DO UPDATE SET section_id = EXCLUDED.section_id, topic_ids = EXCLUDED.topic_ids`
          yield* groupEvents.publish(input.groupId)
          const members = yield* sql<{ memberId: string }>`
          SELECT member_id FROM group_members WHERE group_id = ${input.groupId} AND member_id LIKE 'p\\_%'`
          yield* push(
            members.map((m) => m.memberId as PersonId),
            input.channelId,
          )
          const all = yield* sql<{
            topicIds: ReadonlyArray<string> | null
            sectionId: string | null
            position: number
          }>`
          SELECT topic_ids, section_id, position FROM channel_links
          WHERE channel_id = ${input.channelId} AND group_id = ${input.groupId}`
          const channel = (yield* loadChannels(sql, [input.channelId])).get(input.channelId)!
          return {
            channelId: input.channelId,
            groupId: input.groupId,
            sectionId: all[0]!.sectionId as SectionId | null,
            position: all[0]!.position,
            topicIds: all[0]!.topicIds,
            channel,
          } satisfies ChannelLink
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const unlink = Effect.fn("ChannelService.unlink")(
        function* (me: PersonId, channelId: ChannelId, groupId: GroupId) {
          const access = yield* accessTo(sql, channelId, me)
          if (!access?.admin) yield* permissions.require(inGroup(groupId), me, "ManageRooms")
          const deleted =
            yield* sql`DELETE FROM channel_links WHERE channel_id = ${channelId} AND group_id = ${groupId} RETURNING 1`
          if (deleted.length === 0) return yield* new NotFound({ what: "link", id: channelId })
          yield* groupEvents.publish(groupId)
          // Members who can no longer read it lose the row; the rest get it again.
          const members = yield* sql<{ memberId: string }>`
          SELECT member_id FROM group_members WHERE group_id = ${groupId} AND member_id LIKE 'p\\_%'`
          yield* Effect.forEach(
            members,
            (m) =>
              accessTo(sql, channelId, m.memberId).pipe(
                Effect.flatMap((a) =>
                  a?.canRead
                    ? push([m.memberId as PersonId], channelId)
                    : events.publish([m.memberId as PersonId], { _tag: "ChannelRemoved", channelId }),
                ),
              ),
            { discard: true },
          )
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const links = Effect.fn("ChannelService.links")(
        function* (me: PersonId, channelId: ChannelId) {
          yield* requireAdmin(me, channelId)
          const rows = yield* sql<{ groupId: string; groupName: string; topicIds: ReadonlyArray<string> | null }>`
          SELECT cl.group_id, g.name AS group_name, cl.topic_ids FROM channel_links cl JOIN groups g ON g.id = cl.group_id
          WHERE cl.channel_id = ${channelId} AND ${workspace.groupShown(sql`cl.group_id`)} ORDER BY g.name, g.id`
          return rows.map((r) => ({ groupId: r.groupId as GroupId, groupName: r.groupName, topicIds: r.topicIds }))
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      // ---- the Feed ----------------------------------------------------------------------

      const feedPosts = Effect.fn("ChannelService.feedPosts")(
        function* (
          me: PersonId,
          folderId: FolderId | null,
          channelId: ChannelId | null,
          before: FeedCursor | null,
          limit: number,
        ) {
          if (!rules.channels) return []
          const cursor = before
            ? sql`AND (m.created_at, m.id) < (${before.createdAt}::float8, ${before.id}::text)`
            : sql``
          const cap = Math.min(limit, 100)
          let rows: ReadonlyArray<MessageRow>
          if (channelId !== null) {
            const access = yield* accessTo(sql, channelId, me)
            if (!access?.canRead) return yield* new NotFound({ what: "channel", id: channelId })
            rows = yield* sql<MessageRow>`
            SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM channels ch JOIN messages m ON m.conversation_id = ch.conversation_id
            WHERE ch.id = ${channelId} AND m.thread_root_id IS NULL AND m.deleted_at IS NULL AND ${notHidden(sql, me)} AND m.kind IN ${sql.in(POST_KINDS)}
              AND ${topicFilter(sql, access)} ${cursor}
            ORDER BY m.created_at DESC, m.id DESC LIMIT ${cap}`
          } else {
            // A folder narrows to its channels: picked ones (whole, or only some topics) and, when it takes them all, every one.
            let folderFilter = sql`TRUE`
            if (folderId !== null) {
              const [f] = yield* sql<{ types: string; channels: string }>`
              SELECT types::text AS types, channels::text AS channels FROM chat_folders WHERE id = ${folderId} AND person_id = ${me}`
              if (!f) return yield* new NotFound({ what: "folder", id: folderId })
              const types = JSON.parse(f.types) as { channels?: boolean }
              const picks = JSON.parse(f.channels) as Array<{
                channelId: string
                topicIds: ReadonlyArray<string> | null
              }>
              if (!types.channels) {
                const clauses = picks.map((p) =>
                  p.topicIds === null
                    ? sql`ch.id = ${p.channelId}`
                    : p.topicIds.length === 0
                      ? sql`FALSE`
                      : sql`(ch.id = ${p.channelId} AND m.tags[1] IN ${sql.in(p.topicIds)})`,
                )
                folderFilter = clauses.length === 0 ? sql`FALSE` : sql`(${sql.or(clauses)})`
              }
            }
            rows = yield* sql<MessageRow>`
            SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM channel_members cm
            JOIN channels ch ON ch.id = cm.channel_id
            JOIN messages m ON m.conversation_id = ch.conversation_id
            WHERE cm.member_id = ${me} AND cm.show_in IN ('feed', 'both')
              AND m.thread_root_id IS NULL AND m.deleted_at IS NULL AND ${notHidden(sql, me)} AND m.kind IN ${sql.in(POST_KINDS)}
              AND (cm.topics IS NULL OR cardinality(m.tags) = 0 OR m.tags[1] IN (SELECT jsonb_array_elements_text(cm.topics)))
              AND ${folderFilter} ${cursor}
            ORDER BY m.created_at DESC, m.id DESC LIMIT ${cap}`
          }
          return yield* loadMessages(sql, rows, me)
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      // ---- saved posts -------------------------------------------------------------------

      /**
       * SQL for "`m` is a channel post `me` can read now": `accessTo(...).canRead` with a link's topic limits, as one
       * condition, so a page is filtered before its LIMIT.
       */
      const readablePost = (me: string) => sql`
        m.thread_root_id IS NULL AND m.deleted_at IS NULL AND ${notHidden(sql, me)} AND m.kind IN ${sql.in(POST_KINDS)} AND EXISTS (
          SELECT 1 FROM channels ch WHERE ch.conversation_id = m.conversation_id AND (
            ch.visibility = 'public'
            OR EXISTS (SELECT 1 FROM channel_members cm WHERE cm.channel_id = ch.id AND cm.member_id = ${me})
            OR EXISTS (
              SELECT 1 FROM channel_links cl JOIN group_members gm ON gm.group_id = cl.group_id AND gm.member_id = ${me}
              WHERE cl.channel_id = ch.id
                AND (cl.topic_ids IS NULL OR m.tags[1] IN (SELECT jsonb_array_elements_text(cl.topic_ids))))))`

      const savedPosts = Effect.fn("ChannelService.savedPosts")(function* (
        me: PersonId,
        before: SavedCursor | null,
        limit: number,
      ) {
        if (!rules.channels) return []
        const cursor = before
          ? sql`AND (sp.saved_at, sp.message_id) < (${before.savedAt}::float8, ${before.id}::text)`
          : sql``
        const rows = yield* sql<MessageRow & { savedAt: number }>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)}, sp.saved_at FROM saved_posts sp JOIN messages m ON m.id = sp.message_id
          WHERE sp.person_id = ${me} AND ${readablePost(me)} ${cursor}
          ORDER BY sp.saved_at DESC, sp.message_id DESC LIMIT ${Math.min(limit, 100)}`
        const messages = yield* loadMessages(sql, rows, me)
        return messages.map((message, i): SavedPost => ({ message, savedAt: rows[i]!.savedAt }))
      }, Effect.orDie)

      const savedPostIds = Effect.fn("ChannelService.savedPostIds")(function* (me: PersonId) {
        if (!rules.channels) return []
        const rows = yield* sql<{ id: MessageId }>`
          SELECT m.id FROM saved_posts sp JOIN messages m ON m.id = sp.message_id
          WHERE sp.person_id = ${me} AND ${readablePost(me)}
          ORDER BY sp.saved_at DESC, sp.message_id DESC`
        return rows.map((r) => r.id)
      }, Effect.orDie)

      const setSavedPost = Effect.fn("ChannelService.setSavedPost")(
        function* (me: PersonId, messageId: MessageId, saved: boolean) {
          if (saved) yield* channelsOn
          if (saved) {
            const [post] = yield* sql`SELECT 1 FROM messages m WHERE m.id = ${messageId} AND ${readablePost(me)}`
            if (!post) return yield* new NotFound({ what: "post", id: messageId })
            yield* sql`
              INSERT INTO saved_posts (person_id, message_id, saved_at) VALUES (${me}, ${messageId}, ${yield* now})
              ON CONFLICT DO NOTHING`
          } else yield* sql`DELETE FROM saved_posts WHERE person_id = ${me} AND message_id = ${messageId}`
          yield* events.publish([me], { _tag: "SavedPostChanged", messageId, saved })
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const feedPrefs = Effect.fn("ChannelService.feedPrefs")(function* (me: PersonId) {
        const [row] = yield* sql<{ prefs: string }>`SELECT prefs::text AS prefs FROM feed_prefs WHERE person_id = ${me}`
        return row
          ? ({ ...DEFAULT_FEED_PREFS, ...(JSON.parse(row.prefs) as Partial<FeedPrefs>) } as FeedPrefs)
          : DEFAULT_FEED_PREFS
      }, Effect.orDie)

      const setFeedPrefs = Effect.fn("ChannelService.setFeedPrefs")(function* (me: PersonId, prefs: FeedPrefs) {
        yield* sql`
          INSERT INTO feed_prefs (person_id, prefs) VALUES (${me}, ${JSON.stringify(prefs)}::jsonb)
          ON CONFLICT (person_id) DO UPDATE SET prefs = EXCLUDED.prefs`
        yield* events.publish([me], { _tag: "FeedPrefsChanged", prefs })
        return prefs
      }, Effect.orDie)

      const changed = Effect.fn("ChannelService.changed")(function* (
        conversationId: ConversationId,
        post: boolean,
        except: string | null = null,
      ) {
        if (!post) return
        const [c] = yield* sql<{ channelId: string | null }>`
          SELECT channel_id FROM conversations WHERE id = ${conversationId} AND kind = 'channel'`
        if (c?.channelId) yield* pushAudience(c.channelId, except)
      }, Effect.orDie)

      return ChannelService.of({
        create,
        update,
        setPhoto,
        photo,
        delete: del,
        setTopics,
        setPostTopic,
        mine,
        get,
        resolve,
        previewInvite,
        join,
        leave,
        setMembership,
        mute,
        inviteCode,
        resetInvite,
        subscribers,
        setRole,
        transferOwnership,
        addBot,
        remove,
        link,
        unlink,
        links,
        feedPosts,
        savedPosts,
        savedPostIds,
        setSavedPost,
        feedPrefs,
        setFeedPrefs,
        changed,
        close,
        reopen,
      })
    }),
  )
}
