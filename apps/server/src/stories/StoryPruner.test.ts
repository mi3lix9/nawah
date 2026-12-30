import { it } from "@effect/vitest"
import type { GroupId, PersonId, Story, StoryId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { ConversationService, groupWith, person, send, TestApp } from "../../test/support.ts"
import { MediaService } from "../media/MediaService.ts"
import { MediaStore } from "../media/MediaStore.ts"
import { MessageService } from "../messages/MessageService.ts"
import { now } from "../util.ts"
import { DELETED_STORY_MS, pruneStories, STORY_ARCHIVE_MS } from "./StoryPruner.ts"
import { StoryService } from "./StoryService.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 11, 12, 13, 14, 15, 16, 17])

const post = (me: PersonId, extra: { viewer?: PersonId; groupId?: GroupId; keepOnProfile?: boolean } = {}) =>
  Effect.gen(function* () {
    const media = yield* (yield* MediaService).upload(me, "image/png", PNG, { name: "s" })
    const story = yield* (yield* StoryService).post(me, {
      content: { _tag: "media", mediaId: media.id },
      caption: "at home",
      audience: extra.groupId ? null : { _tag: "selected", personIds: [extra.viewer!] },
      groupId: extra.groupId ?? null,
      hours: 24,
      keepOnProfile: extra.keepOnProfile ?? false,
      allowSaving: true,
    })
    return { ...story, file: media.id }
  })
/** The Story expired (or was deleted) this long ago. */
const ago = (column: "expires_at" | "deleted_at", ms: number, ...stories: ReadonlyArray<{ id: StoryId }>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const ids = stories.map((s) => s.id)
    yield* sql`UPDATE stories SET ${sql(column)} = ${(yield* now) - ms} WHERE id = ANY(${ids}::text[])`
  })
/** What is left of each: its row, how many opened it, its file. */
const left = (...stories: ReadonlyArray<Pick<Story, "id"> & { file: string }>) =>
  Effect.forEach(stories, (s) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const [row] = yield* sql<{ story: number; views: number; media: number }>`
        SELECT (SELECT count(*) FROM stories WHERE id = ${s.id})::int AS story,
               (SELECT count(*) FROM story_views WHERE story_id = ${s.id})::int AS views,
               (SELECT count(*) FROM media WHERE id = ${s.file})::int AS media`
      return [row!.story, row!.views, row!.media, (yield* (yield* MediaStore).open(s.file)) ? 1 : 0].join("")
    }),
  )
const ALL = "1111"
const NOTHING = "0000"

it.layer(TestApp, { timeout: 120_000 })("StoryPruner", (it) => {
  it.effect("30 days after it expired, not before; a kept one stays, and goes once it is taken off the profile", () =>
    Effect.gen(function* () {
      const stories = yield* StoryService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const [over, young, kept] = [
        yield* post(ann.id, { viewer: ben.id }),
        yield* post(ann.id, { viewer: ben.id }),
        yield* post(ann.id, { viewer: ben.id, keepOnProfile: true }),
      ]
      for (const s of [over, young, kept]) yield* stories.react(ben.id, s.id, "❤️")
      yield* ago("expires_at", STORY_ARCHIVE_MS, over, kept)
      yield* ago("expires_at", STORY_ARCHIVE_MS - 1, young)
      expect(yield* pruneStories(500)).toBe(1)
      expect(yield* left(over, young, kept)).toEqual([NOTHING, ALL, ALL])
      expect((yield* stories.archive(ann.id, 0, 10)).map((s) => s.id).sort()).toEqual([young.id, kept.id].sort())
      yield* stories.keep(ann.id, kept.id, false)
      yield* pruneStories(500)
      expect(yield* left(young, kept)).toEqual([ALL, NOTHING])
      expect((yield* Effect.flip(stories.keep(ann.id, kept.id, true)))._tag).toBe("NotFound")
    }),
  )

  it.effect("a deleted one goes an hour later, a kept one too; a Group's follow the same rules, in small batches", () =>
    Effect.gen(function* () {
      const stories = yield* StoryService
      const { people, group } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = [people[0]!, people[1]!]
      const mine = yield* post(ann.id, { viewer: ben.id, keepOnProfile: true })
      const groups = [
        yield* post(ann.id, { groupId: group.id }),
        yield* post(ann.id, { groupId: group.id }),
        yield* post(ann.id, { groupId: group.id }),
      ]
      for (const s of [mine, ...groups]) yield* stories.view(ben.id, s.id)
      yield* stories.delete(ann.id, mine.id)
      yield* stories.delete(ann.id, groups[0]!.id)
      yield* pruneStories(500)
      expect(yield* left(mine, ...groups)).toEqual([ALL, ALL, ALL, ALL])
      yield* ago("deleted_at", DELETED_STORY_MS, mine, groups[0]!)
      yield* ago("expires_at", STORY_ARCHIVE_MS, groups[1]!)
      expect(yield* pruneStories(1)).toBe(3)
      expect(yield* left(mine, ...groups)).toEqual([NOTHING, NOTHING, NOTHING, ALL])
    }),
  )

  it.effect("a file that is also in a message outlives the Story", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const chat = yield* (yield* ConversationService).openInvitedChat(ann.id, ben.id)
      const story = yield* post(ann.id, { viewer: ben.id })
      yield* send(ann.id, chat.id, "", {
        content: { _tag: "media", items: [{ _tag: "upload", mediaId: story.file }] },
      })
      yield* ago("expires_at", STORY_ARCHIVE_MS, story)
      yield* pruneStories(500)
      expect(yield* left(story)).toEqual(["0011"])
    }),
  )

  it.effect("a reply and a reaction to an erased Story read as they did once it had expired", () =>
    Effect.gen(function* () {
      const stories = yield* StoryService
      const messages = yield* MessageService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* (yield* ConversationService).openInvitedChat(ann.id, ben.id)
      const story = yield* post(ann.id, { viewer: ben.id })
      const reply = yield* stories.reply(ben.id, story.id, "nice place", "client-id-1")
      yield* stories.react(ben.id, story.id, "❤️")
      const read = (who: PersonId) =>
        Effect.map(messages.list(who, reply.conversationId, null, 10), (l) => l.map((m) => [m.body, m.story]))
      yield* ago("expires_at", STORY_ARCHIVE_MS, story)
      const expired = [yield* read(ann.id), yield* read(ben.id)]
      yield* pruneStories(500)
      expect(yield* left(story)).toEqual([NOTHING])
      expect([yield* read(ann.id), yield* read(ben.id)]).toEqual(expired)
      const quote = { storyId: story.id, owner: { _tag: "person", personId: ann.id }, content: null, expired: true }
      const both = [...expired[0]!].sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      expect(both).toEqual([
        ["", { ...quote, reaction: "❤️" }],
        ["nice place", { ...quote, reaction: null }],
      ])
    }),
  )
})
