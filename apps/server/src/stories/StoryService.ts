import {
  type AgainstRules,
  Forbidden,
  Invalid,
  MAX_ACTIVE_STORIES,
  MAX_STORY_VIDEO_MS,
  NotFound,
  RateLimited,
  type GroupId,
  type Message,
  type NewStoryContent,
  type PersonId,
  type Story,
  type StoryAudience,
  type StoryFeed,
  type StoryHours,
  type StoryId,
  type StoryOwner,
  type StoryRing,
  type StorySettings,
  type StoryViewer,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient, type Statement } from "effect/sql"
import { OwnerSettingsRef, storiesOff } from "../config/ownerSettings.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { holdMedia } from "../media/trash.ts"
import { onlyEvidence } from "../reports/files.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { type MediaRow, MEDIA_COLUMNS } from "../messages/content.ts"
import { MessageService } from "../messages/MessageService.ts"
import { WordFilter } from "../safety/WordFilter.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
import { asMember, asPerson, dedupe, newId, now } from "../util.ts"
import { storyContent } from "./refs.ts"
import { ownerOf, STORY_COLUMNS, storyActive, storyVisible, type StoryRow } from "./visibility.ts"

const HOUR_MS = 3_600_000

export interface PostStory {
  readonly content: NewStoryContent
  readonly caption: string
  readonly audience: StoryAudience | null
  readonly groupId: GroupId | null
  readonly hours: StoryHours
  readonly keepOnProfile: boolean
  readonly allowSaving: boolean
}

/**
 * Stories: posting, who sees what, views and reactions, replies (a message in the 1:1 Chat), the profile and the
 * archive, and the person's story settings. Visibility is one SQL predicate (`storyVisible`) shared with the media
 * route and with `Message.story`, so every reader agrees. Nothing expires by a job: a story is alive while
 * `expires_at > now` and it isn't deleted. `StoryPruner` erases it later.
 */
export class StoryService extends Context.Service<
  StoryService,
  {
    feed(me: PersonId): Effect.Effect<StoryFeed>
    post(me: PersonId, input: PostStory): Effect.Effect<Story, NotFound | Forbidden | Invalid | AgainstRules>
    delete(me: PersonId, storyId: StoryId): Effect.Effect<void, NotFound | Forbidden>
    // For reports (specs/safety/REPORTS.md); whether that is allowed was asked.
    removeReported(storyId: StoryId): Effect.Effect<void>
    /** Who sees it now. */
    audience(storyId: StoryId): Effect.Effect<Array<PersonId>>
    /** Takes it off the apps of `from`, but for its author's. */
    conceal(storyId: StoryId, from: ReadonlyArray<PersonId>): Effect.Effect<void>
    /** Whoever may see it gets it again; `quietly`: but for its author. */
    reveal(storyId: StoryId, quietly: boolean): Effect.Effect<void>
    keep(me: PersonId, storyId: StoryId, keep: boolean): Effect.Effect<Story, NotFound | Forbidden>
    view(me: PersonId, storyId: StoryId): Effect.Effect<void, NotFound | Forbidden>
    react(me: PersonId, storyId: StoryId, emoji: string | null): Effect.Effect<Story, NotFound | Forbidden | Invalid>
    reply(
      me: PersonId,
      storyId: StoryId,
      body: string,
      clientId: string,
    ): Effect.Effect<Message, NotFound | Forbidden | Invalid | RateLimited>
    viewers(
      me: PersonId,
      storyId: StoryId,
      offset: number,
      limit: number,
    ): Effect.Effect<Array<StoryViewer>, NotFound | Forbidden>
    profile(me: PersonId, owner: StoryOwner, offset: number, limit: number): Effect.Effect<Array<Story>>
    archive(me: PersonId, offset: number, limit: number): Effect.Effect<Array<Story>>
    setEnabled(me: PersonId, enabled: boolean): Effect.Effect<StorySettings>
    setCloseFriends(me: PersonId, personIds: ReadonlyArray<PersonId>): Effect.Effect<StorySettings>
    hide(me: PersonId, owner: StoryOwner, hidden: boolean): Effect.Effect<StorySettings>
  }
>()("@nawah/server/stories/StoryService") {
  static readonly layer = Layer.effect(
    StoryService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const filter = yield* WordFilter
      /** `s` may be seen by this viewer (a person id, or an SQL expression of one). */
      const visibleTo = (viewer: string | Statement.Fragment) => storyVisible(sql, viewer, workspace.groupShown)
      const events = yield* LiveEvents
      const permissions = yield* GroupPermissions
      const conversations = yield* ConversationService
      const messages = yield* MessageService

      const person = (id: string) => asPerson(id)
      const { rules } = yield* OwnerSettingsRef
      const storiesOn = Effect.suspend(() => (rules.stories ? Effect.void : Effect.fail(storiesOff)))

      // ── reading ───────────────────────────────────────────────────────────────────────────────

      /** The Groups among `groupIds` where `viewer` holds ManageGroup. */
      const adminGroups = Effect.fnUntraced(function* (viewer: string, groupIds: ReadonlyArray<string>) {
        const out = new Set<string>()
        yield* Effect.forEach(
          groupIds,
          (g) =>
            permissions.forGroup(g as GroupId, viewer).pipe(
              Effect.map((set) => {
                if (set.includes("ManageGroup")) out.add(g)
              }),
              Effect.catchTag("NotFound", () => Effect.void),
            ),
          { concurrency: 5, discard: true },
        )
        return out
      })

      /**
       * Stories as `viewer` sees them (null: as a stranger who opened nothing). The poster, and a Group story's
       * ManageGroup admins, also get the audience, the view count and the reaction count.
       */
      const build = Effect.fnUntraced(function* (viewer: string | null, rows: ReadonlyArray<StoryRow>) {
        if (rows.length === 0) return [] as Array<Story>
        const ids = rows.map((r) => r.id)
        const mediaIds = dedupe(rows.flatMap((r) => (r.mediaId ? [r.mediaId] : [])))
        const media =
          mediaIds.length === 0
            ? []
            : yield* sql<MediaRow>`SELECT ${sql.unsafe(MEDIA_COLUMNS)} FROM media WHERE ${sql.in("id", mediaIds)}`.pipe(
                Effect.orDie,
              )
        const mediaById = new Map(media.map((m) => [m.id, m]))
        const seen = new Map<string, string | null>()
        if (viewer !== null)
          for (const v of yield* sql<{ storyId: string; reaction: string | null }>`
            SELECT story_id, reaction FROM story_views WHERE person_id = ${viewer} AND ${sql.in("story_id", ids)}`.pipe(
            Effect.orDie,
          ))
            seen.set(v.storyId, v.reaction)
        const admin =
          viewer === null
            ? new Set<string>()
            : yield* adminGroups(viewer, dedupe(rows.filter((r) => r.ownerKind === "group").map((r) => r.ownerId)))
        const privileged = (r: StoryRow) =>
          viewer !== null && (r.authorId === viewer || (r.ownerKind === "group" && admin.has(r.ownerId)))
        const counted = rows.filter(privileged).map((r) => r.id)
        const counts = new Map<string, { views: number; reactions: number }>()
        if (counted.length > 0)
          for (const c of yield* sql<{ storyId: string; views: number; reactions: number }>`
            SELECT story_id, count(*)::int AS views, count(reaction)::int AS reactions
            FROM story_views WHERE ${sql.in("story_id", counted)} GROUP BY story_id`.pipe(Effect.orDie))
            counts.set(c.storyId, c)
        return rows.flatMap((r): Array<Story> => {
          const content = storyContent(r, mediaById)
          if (content === null) return []
          const full = privileged(r)
          return [
            {
              id: r.id as StoryId,
              owner: ownerOf(r),
              authorId: person(r.authorId),
              content,
              caption: r.caption,
              mentions: r.mentions.map((m) => ({ memberId: asMember(m.memberId), start: m.start, end: m.end })),
              audience: full ? ((r.audience as StoryAudience | null) ?? null) : null,
              closeFriends: r.closeFriends,
              createdAt: r.createdAt,
              expiresAt: r.expiresAt,
              keepOnProfile: r.keepOnProfile,
              allowSaving: r.allowSaving,
              viewed: viewer !== null && (r.authorId === viewer || seen.has(r.id)),
              myReaction: seen.get(r.id) ?? null,
              viewCount: counts.get(r.id)?.views ?? 0,
              reactionCount: counts.get(r.id)?.reactions ?? 0,
            } as Story,
          ]
        })
      })

      const rowById = Effect.fnUntraced(function* (id: string) {
        const [row] = yield* sql<StoryRow>`
          SELECT ${sql.unsafe(STORY_COLUMNS)} FROM stories s WHERE s.id = ${id} AND s.deleted_at IS NULL`.pipe(
          Effect.orDie,
        )
        return row ?? null
      })

      /** A story that is alive now and that `me` may see, else NotFound. */
      const activeFor = Effect.fnUntraced(function* (me: string, id: string) {
        const t = yield* now
        const [row] = yield* sql<StoryRow>`
          SELECT ${sql.unsafe(STORY_COLUMNS)} FROM stories s
          WHERE s.id = ${id} AND ${storyActive(sql, t)} AND ${visibleTo(me)}`.pipe(Effect.orDie)
        if (!row) return yield* new NotFound({ what: "story", id })
        return row
      })

      /** The poster, or a Group story's ManageGroup admin. NotFound for a story `me` can't see, Forbidden otherwise. */
      const managed = Effect.fnUntraced(function* (me: string, id: string) {
        const row = yield* rowById(id)
        if (!row) return yield* new NotFound({ what: "story", id })
        if (row.authorId === me) return row
        const [visible] = yield* sql<{ ok: boolean }>`
          SELECT ${visibleTo(me)} AS ok FROM stories s WHERE s.id = ${id}`.pipe(Effect.orDie)
        if (!visible?.ok) return yield* new NotFound({ what: "story", id })
        if (row.ownerKind === "group" && (yield* adminGroups(me, [row.ownerId])).has(row.ownerId)) return row
        return yield* new Forbidden({ message: "Only the poster or a Group admin can do this" })
      })

      const one = Effect.fnUntraced(function* (viewer: string, row: StoryRow) {
        return (yield* build(viewer, [row]))[0]!
      })

      // ── who is told ───────────────────────────────────────────────────────────────────────────

      /** The people who may see the story, from the people the audience names, filtered by the one visibility rule. */
      const audienceOf = Effect.fnUntraced(function* (row: StoryRow) {
        const named = (rows: ReadonlyArray<{ id: string }>) => rows.map((r) => r.id)
        const a = row.audience
        const candidates =
          row.ownerKind === "group"
            ? named(
                yield* sql<{ id: string }>`
                  SELECT member_id AS id FROM group_members WHERE group_id = ${row.ownerId} AND member_id LIKE 'p\\_%'`,
              )
            : a?._tag === "contacts"
              ? named(
                  yield* sql<{ id: string }>`SELECT contact_id AS id FROM contacts WHERE person_id = ${row.ownerId}`,
                )
              : a?._tag === "closeFriends"
                ? named(
                    yield* sql<{
                      id: string
                    }>`SELECT person_id AS id FROM close_friends WHERE owner_id = ${row.ownerId}`,
                  )
                : a?._tag === "selected"
                  ? [...(a.personIds ?? [])]
                  : a?._tag === "groups" && (a.groupIds ?? []).length > 0
                    ? named(
                        yield* sql<{ id: string }>`
                          SELECT DISTINCT member_id AS id FROM group_members
                          WHERE ${sql.in("group_id", a.groupIds ?? [])} AND member_id LIKE 'p\\_%'`,
                      )
                    : []
        const wanted = dedupe(candidates.filter((c) => c !== row.authorId))
        if (wanted.length === 0) return [row.authorId]
        const seeing = yield* sql<{ id: string }>`
          SELECT p.id FROM people p JOIN stories s ON s.id = ${row.id}
          WHERE ${sql.in("p.id", wanted)} AND ${visibleTo(sql`p.id`)}`
        return [row.authorId, ...seeing.map((r) => r.id)]
      }, Effect.orDie)

      /** The poster, and for a Group story its ManageGroup admins. */
      const privilegedOf = Effect.fnUntraced(function* (row: StoryRow) {
        const out = new Set<string>([row.authorId])
        if (row.ownerKind === "group") {
          const members = yield* sql<{ memberId: string }>`
            SELECT member_id FROM group_members
            WHERE group_id = ${row.ownerId} AND role IN ('owner', 'admin') AND member_id LIKE 'p\\_%'`.pipe(
            Effect.orDie,
          )
          for (const m of members)
            if ((yield* adminGroups(m.memberId, [row.ownerId])).has(row.ownerId)) out.add(m.memberId)
        }
        return out
      })

      /**
       * Sends StoryUpserted to `recipients` (default: everyone who may see it). Each person gets their own view of it
       * (what they opened and reacted); the poster and Group admins also get the counts and the audience.
       */
      const publishUpsert = Effect.fnUntraced(function* (row: StoryRow, recipients?: ReadonlyArray<string>) {
        const everyone = recipients ?? (yield* audienceOf(row))
        const privileged = yield* privilegedOf(row)
        const reactions = new Map(
          (yield* sql<{ personId: string; reaction: string | null }>`
            SELECT person_id, reaction FROM story_views WHERE story_id = ${row.id}`.pipe(Effect.orDie)).map(
            (v) => [v.personId, v.reaction] as const,
          ),
        )
        const [generic] = yield* build(null, [row])
        if (!generic) return
        // Every recipient goes through the visibility rule, so a block always wins (over Group admin, and over a
        // caller's explicit list such as people just added to Close friends).
        const candidates = dedupe([...everyone, ...(recipients ? [] : privileged)])
        if (candidates.length === 0) return
        const allowed = new Set(
          (yield* sql<{ id: string }>`
            SELECT p.id FROM people p JOIN stories s ON s.id = ${row.id}
            WHERE ${sql.in("p.id", candidates)} AND ${visibleTo(sql`p.id`)}`.pipe(Effect.orDie)).map((r) => r.id),
        )
        for (const p of candidates.filter((c) => allowed.has(c))) {
          const story = privileged.has(p)
            ? yield* one(p, row)
            : { ...generic, viewed: reactions.has(p), myReaction: reactions.get(p) ?? null }
          yield* events.publish([person(p)], { _tag: "StoryUpserted", story })
        }
      })

      // ── feed ──────────────────────────────────────────────────────────────────────────────────

      const settingsOf = Effect.fnUntraced(function* (me: string) {
        const [row] = yield* sql<{ enabled: boolean }>`SELECT enabled FROM story_settings WHERE person_id = ${me}`
        const friends = yield* sql<{ personId: string }>`
          SELECT person_id FROM close_friends WHERE owner_id = ${me} ORDER BY created_at, person_id`
        const hidden = yield* sql<{ ownerKey: string }>`
          SELECT owner_key FROM story_hidden WHERE viewer_id = ${me} ORDER BY owner_key`
        return {
          enabled: row?.enabled ?? true,
          closeFriends: friends.map((f) => person(f.personId)),
          hidden: hidden.map(
            (h): StoryOwner =>
              (h.ownerKey.startsWith("g_")
                ? { _tag: "group", groupId: h.ownerKey }
                : { _tag: "person", personId: h.ownerKey }) as StoryOwner,
          ),
        } satisfies StorySettings
      }, Effect.orDie)

      const feed = Effect.fn("StoryService.feed")(function* (me: PersonId) {
        const t = yield* now
        const rows = yield* sql<StoryRow>`
          SELECT ${sql.unsafe(STORY_COLUMNS)} FROM stories s
          WHERE ${rules.stories} AND ${storyActive(sql, t)} AND ${visibleTo(me)}
          ORDER BY s.created_at, s.id`
        const stories = yield* build(me, rows)
        const settings = yield* settingsOf(me)
        const hiddenKeys = new Set(settings.hidden.map((o) => (o._tag === "group" ? o.groupId : o.personId)))
        const keyOf = (s: Story) => (s.owner._tag === "group" ? s.owner.groupId : s.owner.personId)
        const byOwner = new Map<string, Array<Story>>()
        for (const s of stories) byOwner.set(keyOf(s), [...(byOwner.get(keyOf(s)) ?? []), s])
        const ring = (owner: StoryOwner, list: ReadonlyArray<Story>): StoryRing => {
          const unseen = list.filter((s) => !s.viewed)
          return {
            owner,
            stories: list,
            unseen: unseen.length > 0,
            closeFriends: unseen.length > 0 && unseen.every((s) => s.closeFriends),
          }
        }
        const mine = ring({ _tag: "person", personId: me } as StoryOwner, byOwner.get(me) ?? [])
        const rings = [...byOwner.entries()]
          .filter(([key]) => key !== me)
          .map(([, list]) => ring(list[0]!.owner, list))
          .sort(
            (a, b) =>
              Number(b.unseen) - Number(a.unseen) ||
              Math.max(...b.stories.map((s) => s.createdAt)) - Math.max(...a.stories.map((s) => s.createdAt)),
          )
        const keyOfRing = (r: StoryRing) => (r.owner._tag === "group" ? r.owner.groupId : r.owner.personId)
        return {
          mine,
          rings: rings.filter((r) => !hiddenKeys.has(keyOfRing(r))),
          hidden: rings.filter((r) => hiddenKeys.has(keyOfRing(r))),
          settings,
        } satisfies StoryFeed
      }, Effect.orDie)

      // ── posting ───────────────────────────────────────────────────────────────────────────────

      /** The audience as stored: ids deduplicated, the poster left out, every Group one the poster is in. */
      const checkAudience = Effect.fnUntraced(function* (me: string, audience: StoryAudience | null) {
        if (audience === null) return yield* new Invalid({ message: "Pick who can see this story" })
        switch (audience._tag) {
          case "contacts":
            return { _tag: "contacts", except: dedupe(audience.except).filter((p) => p !== me) } as StoryAudience
          case "closeFriends":
            return audience
          case "selected": {
            const ids = dedupe(audience.personIds).filter((p) => p !== me)
            if (ids.length === 0) return yield* new Invalid({ message: "Pick at least one person" })
            const found = yield* sql<{ id: string }>`SELECT id FROM people WHERE ${sql.in("id", ids)}`.pipe(
              Effect.orDie,
            )
            const missing = ids.find((id) => !found.some((f) => f.id === id))
            if (missing) return yield* new NotFound({ what: "person", id: missing })
            return { _tag: "selected", personIds: ids } as StoryAudience
          }
          case "groups": {
            const ids = dedupe(audience.groupIds)
            const mine = yield* sql<{ groupId: string }>`
              SELECT group_id FROM group_members
              WHERE member_id = ${me} AND ${sql.in("group_id", ids)} AND ${workspace.groupShown(sql`group_id`)}`.pipe(
              Effect.orDie,
            )
            if (mine.length !== ids.length)
              return yield* new Forbidden({ message: "You can only pick Groups you are in" })
            return { _tag: "groups", groupIds: ids } as StoryAudience
          }
        }
      })

      /** The media of a media story: my own upload, an image or a video of at most 60 seconds. */
      const checkMedia = Effect.fnUntraced(function* (me: string, mediaId: string) {
        const [m] = yield* sql<{ uploaderId: string; kind: string; durationMs: number | null }>`
          SELECT uploader_id, kind, duration_ms FROM media m WHERE id = ${mediaId} AND NOT ${onlyEvidence(sql)}`.pipe(
          Effect.orDie,
        )
        if (!m || m.uploaderId !== me) return yield* new NotFound({ what: "media", id: mediaId })
        if (m.kind !== "image" && m.kind !== "video")
          return yield* new Invalid({ message: "A story is a photo, a video or a text card" })
        if (m.kind === "video" && (m.durationMs === null || m.durationMs > MAX_STORY_VIDEO_MS))
          return yield* new Invalid({ message: "A story video is 60 seconds at most" })
      })

      const post = Effect.fn("StoryService.post")(function* (me: PersonId, input: PostStory) {
        yield* storiesOn
        const group = input.groupId
        if (group !== null) yield* permissions.require(inGroup(group), me, "ManageGroup")
        const audience = group === null ? yield* checkAudience(me, input.audience) : null
        if (input.content._tag === "media") yield* checkMedia(me, input.content.mediaId)
        yield* filter.check([input.caption, input.content._tag === "text" ? input.content.text : null])
        const t = yield* now
        const ownerKind = group === null ? "person" : "group"
        const ownerId = group ?? me
        const [active] = yield* sql<{ n: number }>`
          SELECT count(*)::int AS n FROM stories s
          WHERE s.owner_kind = ${ownerKind} AND s.owner_id = ${ownerId} AND ${storyActive(sql, t)}`.pipe(Effect.orDie)
        if ((active?.n ?? 0) >= MAX_ACTIVE_STORIES)
          return yield* new Invalid({ message: `At most ${MAX_ACTIVE_STORIES} active stories` })
        const id = newId("st")
        const content = input.content
        const insert = sql<StoryRow>`
          INSERT INTO stories AS s (id, owner_kind, owner_id, author_id, content_kind, media_id, text, background, caption,
                                    audience, close_friends, created_at, expires_at, keep_on_profile, allow_saving)
          VALUES (${id}, ${ownerKind}, ${ownerId}, ${me}, ${content._tag}, ${content._tag === "media" ? content.mediaId : null},
                  ${content._tag === "text" ? content.text : null}, ${content._tag === "text" ? content.background : null},
                  ${input.caption}, ${audience === null ? null : JSON.stringify(audience)}::jsonb, ${audience?._tag === "closeFriends"},
                  ${t}, ${t + input.hours * HOUR_MS}, ${input.keepOnProfile}, ${input.allowSaving})
          RETURNING ${sql.unsafe(STORY_COLUMNS)}`
        const [row] = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const gone = yield* holdMedia(content._tag === "media" ? [content.mediaId] : [])
              if (gone !== null) return yield* new NotFound({ what: "media", id: gone })
              return yield* insert
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die), Effect.provideService(SqlClient.SqlClient, sql))
        yield* publishUpsert(row!)
        return yield* one(me, row!)
      })

      // ── changing ──────────────────────────────────────────────────────────────────────────────

      const del = Effect.fn("StoryService.delete")(function* (me: PersonId, storyId: StoryId) {
        yield* takeDown(yield* managed(me, storyId))
      })

      const removeReported = Effect.fn("StoryService.removeReported")(function* (storyId: StoryId) {
        const row = yield* rowById(storyId)
        if (row) yield* takeDown(row)
      })

      /** Everyone who has it is told, whoever they are. */
      const conceal = Effect.fn("StoryService.conceal")(function* (storyId: StoryId, from: ReadonlyArray<PersonId>) {
        const row = yield* rowById(storyId)
        if (!row) return
        yield* events.publish(
          from.filter((p) => p !== row.authorId),
          { _tag: "StoryRemoved", storyId, owner: ownerOf(row) },
        )
      })

      const audience = Effect.fn("StoryService.audience")(function* (storyId: StoryId) {
        const row = yield* rowById(storyId)
        return row ? (yield* audienceOf(row)).map(person) : []
      })

      const reveal = Effect.fn("StoryService.reveal")(function* (storyId: StoryId, quietly: boolean) {
        const row = yield* rowById(storyId)
        if (!row || row.expiresAt <= (yield* now)) return
        yield* publishUpsert(row, quietly ? (yield* audienceOf(row)).filter((p) => p !== row.authorId) : undefined)
      })

      const takeDown = Effect.fnUntraced(function* (row: StoryRow) {
        const storyId = row.id as StoryId
        const audience = yield* audienceOf(row)
        const t = yield* now
        yield* sql`UPDATE stories SET deleted_at = ${t} WHERE id = ${storyId}`.pipe(Effect.orDie)
        yield* events.publish(audience.map(person), {
          _tag: "StoryRemoved",
          storyId,
          owner: ownerOf(row),
        })
      })

      const keep = Effect.fn("StoryService.keep")(function* (me: PersonId, storyId: StoryId, keepIt: boolean) {
        yield* storiesOn
        const row = yield* managed(me, storyId)
        const [updated] = yield* sql<StoryRow>`
          UPDATE stories s SET keep_on_profile = ${keepIt} WHERE s.id = ${storyId}
          RETURNING ${sql.unsafe(STORY_COLUMNS)}`.pipe(Effect.orDie)
        // Erased a moment ago (`StoryPruner`).
        if (!updated) return yield* new NotFound({ what: "story", id: storyId })
        yield* publishUpsert(updated)
        return yield* one(me, updated)
      })

      /** Records the view; true when it is the first. */
      const markViewed = Effect.fnUntraced(function* (me: string, row: StoryRow) {
        if (row.authorId === me) return false
        const t = yield* now
        const inserted = yield* sql`
          INSERT INTO story_views (story_id, person_id, viewed_at) VALUES (${row.id}, ${me}, ${t})
          ON CONFLICT DO NOTHING RETURNING 1`.pipe(Effect.orDie)
        return inserted.length > 0
      })

      /** The poster and Group admins see the counts move; the viewer's own apps see it opened. */
      const tellViewed = Effect.fnUntraced(function* (me: string, row: StoryRow) {
        const privileged = yield* privilegedOf(row)
        yield* publishUpsert(row, dedupe([...privileged, me]))
      })

      const view = Effect.fn("StoryService.view")(function* (me: PersonId, storyId: StoryId) {
        yield* storiesOn
        const row = yield* activeFor(me, storyId)
        if (yield* markViewed(me, row)) yield* tellViewed(me, row)
      })

      /** The Chat between `me` and the poster, opened if needed. */
      const chatWith = (me: PersonId, row: StoryRow) => conversations.openChat(me, person(row.ownerId))

      const react = Effect.fn("StoryService.react")(function* (me: PersonId, storyId: StoryId, emoji: string | null) {
        yield* storiesOn
        const row = yield* activeFor(me, storyId)
        if (row.authorId === me) return yield* new Invalid({ message: "You can't react to your own story" })
        const t = yield* now
        const [before] = yield* sql<{ reaction: string | null }>`
          SELECT reaction FROM story_views WHERE story_id = ${storyId} AND person_id = ${me}`.pipe(Effect.orDie)
        yield* sql`
          INSERT INTO story_views (story_id, person_id, viewed_at, reaction) VALUES (${storyId}, ${me}, ${t}, ${emoji})
          ON CONFLICT (story_id, person_id) DO UPDATE SET reaction = EXCLUDED.reaction`.pipe(Effect.orDie)
        // "Reacted ❤️ to your story": a message in our Chat, for a person's story and a new reaction only. A Chat
        // that can't be opened or written to (the person turned off new Chats) doesn't undo the reaction.
        if (row.ownerKind === "person" && emoji !== null && before?.reaction !== emoji)
          yield* chatWith(me, row).pipe(
            Effect.flatMap((chat) =>
              messages.send({
                conversationId: chat.id,
                authorId: me,
                body: "",
                clientId: null,
                threadRootId: null,
                alsoSentToRoom: false,
                story: { storyId, reaction: emoji },
              }),
            ),
            Effect.ignore,
          )
        yield* tellViewed(me, row)
        return yield* one(me, row)
      })

      const reply = Effect.fn("StoryService.reply")(function* (
        me: PersonId,
        storyId: StoryId,
        body: string,
        clientId: string,
      ) {
        yield* storiesOn
        const row = yield* activeFor(me, storyId)
        if (row.ownerKind === "group") return yield* new Invalid({ message: "Group stories can't be replied to" })
        if (row.authorId === me) return yield* new Invalid({ message: "You can't reply to your own story" })
        const chat = yield* chatWith(me, row)
        const message = yield* (
          messages
            .send({
              conversationId: chat.id,
              authorId: me,
              body,
              clientId,
              threadRootId: null,
              alsoSentToRoom: false,
              story: { storyId, reaction: null },
            })
            // What is said in a Chat is never looked at.
            .pipe(Effect.catchTag("AgainstRules", Effect.die))
        )
        // Replying means it was seen.
        if (yield* markViewed(me, row)) yield* tellViewed(me, row)
        return message
      })

      // ── lists ─────────────────────────────────────────────────────────────────────────────────

      const viewers = Effect.fn("StoryService.viewers")(function* (
        me: PersonId,
        storyId: StoryId,
        offset: number,
        limit: number,
      ) {
        yield* managed(me, storyId)
        const rows = yield* sql<{ personId: string; viewedAt: number; reaction: string | null }>`
          SELECT person_id, viewed_at, reaction FROM story_views WHERE story_id = ${storyId}
          ORDER BY viewed_at DESC, person_id OFFSET ${offset} LIMIT ${limit}`.pipe(Effect.orDie)
        return rows.map(
          (r): StoryViewer =>
            ({ personId: person(r.personId), viewedAt: r.viewedAt, reaction: r.reaction }) as StoryViewer,
        )
      })

      const profile = Effect.fn("StoryService.profile")(function* (
        me: PersonId,
        owner: StoryOwner,
        offset: number,
        limit: number,
      ) {
        if (!rules.stories) return []
        const t = yield* now
        const [kind, id] =
          owner._tag === "group" ? (["group", owner.groupId] as const) : (["person", owner.personId] as const)
        const rows = yield* sql<StoryRow>`
          SELECT ${sql.unsafe(STORY_COLUMNS)} FROM stories s
          WHERE s.owner_kind = ${kind} AND s.owner_id = ${id} AND s.deleted_at IS NULL
            AND s.keep_on_profile AND s.expires_at <= ${t} AND ${visibleTo(me)}
          ORDER BY s.created_at DESC, s.id DESC OFFSET ${offset} LIMIT ${limit}`.pipe(Effect.orDie)
        return yield* build(me, rows)
      })

      const archive = Effect.fn("StoryService.archive")(function* (me: PersonId, offset: number, limit: number) {
        if (!rules.stories) return []
        const t = yield* now
        const rows = yield* sql<StoryRow>`
          SELECT ${sql.unsafe(STORY_COLUMNS)} FROM stories s
          WHERE s.author_id = ${me} AND s.deleted_at IS NULL AND s.expires_at <= ${t}
          ORDER BY s.created_at DESC, s.id DESC OFFSET ${offset} LIMIT ${limit}`.pipe(Effect.orDie)
        return yield* build(me, rows)
      })

      // ── settings ──────────────────────────────────────────────────────────────────────────────

      const tellSettings = Effect.fnUntraced(function* (me: PersonId) {
        const settings = yield* settingsOf(me)
        yield* events.publish([me], { _tag: "StorySettingsChanged", settings })
        return settings
      })

      const setEnabled = Effect.fn("StoryService.setEnabled")(function* (me: PersonId, enabled: boolean) {
        yield* sql`
          INSERT INTO story_settings (person_id, enabled) VALUES (${me}, ${enabled})
          ON CONFLICT (person_id) DO UPDATE SET enabled = EXCLUDED.enabled`.pipe(Effect.orDie)
        return yield* tellSettings(me)
      })

      const setCloseFriends = Effect.fn("StoryService.setCloseFriends")(function* (
        me: PersonId,
        personIds: ReadonlyArray<PersonId>,
      ) {
        const wanted = dedupe(personIds).filter((p) => p !== me)
        const existing =
          wanted.length === 0
            ? []
            : (yield* sql<{ id: string }>`SELECT id FROM people WHERE ${sql.in("id", wanted)}`.pipe(Effect.orDie)).map(
                (p) => p.id,
              )
        const t = yield* now
        const before = new Set(
          (yield* sql<{ personId: string }>`SELECT person_id FROM close_friends WHERE owner_id = ${me}`.pipe(
            Effect.orDie,
          )).map((r) => r.personId),
        )
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`DELETE FROM close_friends WHERE owner_id = ${me}`
              if (existing.length > 0)
                yield* sql`INSERT INTO close_friends (owner_id, person_id, created_at)
                           SELECT ${me}, x, ${t} FROM unnest(${existing}::text[]) AS x`
            }),
          )
          .pipe(Effect.orDie)
        // The list is read when someone looks: people who joined it now see my Close friends stories, people who left don't.
        const added = existing.filter((p) => !before.has(p))
        const removed = [...before].filter((p) => !existing.includes(p))
        const live = yield* sql<StoryRow>`
          SELECT ${sql.unsafe(STORY_COLUMNS)} FROM stories s
          WHERE s.author_id = ${me} AND s.owner_kind = 'person' AND s.audience->>'_tag' = 'closeFriends'
            AND ${storyActive(sql, t)}`.pipe(Effect.orDie)
        for (const story of live) {
          if (added.length > 0) yield* publishUpsert(story, added)
          yield* events.publish(removed.map(person), {
            _tag: "StoryRemoved",
            storyId: story.id as StoryId,
            owner: ownerOf(story),
          })
        }
        return yield* tellSettings(me)
      })

      const hide = Effect.fn("StoryService.hide")(function* (me: PersonId, owner: StoryOwner, hidden: boolean) {
        const key = owner._tag === "group" ? owner.groupId : owner.personId
        if (hidden)
          yield* sql`INSERT INTO story_hidden (viewer_id, owner_key) VALUES (${me}, ${key}) ON CONFLICT DO NOTHING`.pipe(
            Effect.orDie,
          )
        else yield* sql`DELETE FROM story_hidden WHERE viewer_id = ${me} AND owner_key = ${key}`.pipe(Effect.orDie)
        return yield* tellSettings(me)
      })

      return StoryService.of({
        feed,
        post,
        delete: del,
        removeReported,
        audience,
        conceal,
        reveal,
        keep,
        view,
        react,
        reply,
        viewers,
        profile,
        archive,
        setEnabled,
        setCloseFriends,
        hide,
      })
    }),
  )
}
