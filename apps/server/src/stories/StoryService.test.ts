import { it } from "@effect/vitest"
import {
  MAX_ACTIVE_STORIES,
  type GroupId,
  type MediaId,
  type PersonId,
  type StoryAudience,
  type StoryHours,
  type StoryId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { ConversationService, flush, groupWith, listen, makeAdmin, person, TestApp } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { BlocksService } from "../people/BlocksService.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { MediaService } from "../media/MediaService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { StoryService, type PostStory } from "./StoryService.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 11, 12, 13, 14, 15, 16, 17])

const text = (audience: StoryAudience | null, extra: Partial<PostStory> = {}): PostStory => ({
  content: { _tag: "text", text: "hello", background: 1 },
  caption: "",
  audience,
  groupId: null,
  hours: 24 as StoryHours,
  keepOnProfile: false,
  allowSaving: true,
  ...extra,
})

const contacts = (except: ReadonlyArray<PersonId> = []): StoryAudience => ({ _tag: "contacts", except })

/** `owner` puts `who` in their Contacts. */
const addContacts = (owner: PersonId, ...who: ReadonlyArray<PersonId>) =>
  Effect.forEach(who, (w) => Effect.flatMap(ContactsService, (c) => c.add(owner, w, undefined)), {
    discard: true,
  })

/** Who of `people` sees the story in their feed (every ring, hidden or not). */
const seenBy = (storyId: StoryId, people: ReadonlyArray<PersonId>) =>
  Effect.gen(function* () {
    const s = yield* StoryService
    const out: Array<PersonId> = []
    for (const p of people) {
      const feed = yield* s.feed(p)
      const all = [feed.mine, ...feed.rings, ...feed.hidden].flatMap((r) => r.stories)
      if (all.some((x) => x.id === storyId)) out.push(p)
    }
    return out
  })

const sessionOf = (personId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const [row] = yield* sql<{ id: string }>`SELECT id FROM sessions WHERE person_id = ${personId} LIMIT 1`
    return row!.id as never
  })

const photo = (owner: PersonId) =>
  Effect.gen(function* () {
    const m = yield* MediaService
    return (yield* m.upload(owner, "image/png", PNG, { name: "p.png", width: 10, height: 10 })).id as MediaId
  })

const video = (owner: PersonId, durationMs: number | undefined) =>
  Effect.gen(function* () {
    const m = yield* MediaService
    const meta = durationMs === undefined ? { name: "v.mp4" } : { name: "v.mp4", durationMs }
    return (yield* m.upload(owner, "video/mp4", new Uint8Array([1, 2, 3, 4]), meta)).id as MediaId
  })

const canOpen = (viewer: PersonId, mediaId: string) =>
  Effect.gen(function* () {
    const m = yield* MediaService
    const ticket = yield* m.ticket(viewer, yield* sessionOf(viewer))
    return (yield* m.open(ticket.ticket, mediaId)) !== null
  })

it.layer(TestApp, { timeout: 120_000 })("StoryService", (it) => {
  it.effect(
    "Contacts: people the poster added, minus except; adding the poster to your own Contacts is not enough",
    () =>
      Effect.gen(function* () {
        const s = yield* StoryService
        const [ann, ben, cat, dan, eve] = [
          yield* person("ann"),
          yield* person("ben"),
          yield* person("cat"),
          yield* person("dan"),
          yield* person("eve"),
        ]
        yield* addContacts(ann.id, ben.id, cat.id, dan.id)
        // Eve has Ann in her Contacts; Ann never added Eve.
        yield* addContacts(eve.id, ann.id)
        const story = yield* s.post(ann.id, text(contacts([dan.id])))
        expect(yield* seenBy(story.id, [ann.id, ben.id, cat.id, dan.id, eve.id])).toEqual([ann.id, ben.id, cat.id])
        expect(story.audience).toEqual({ _tag: "contacts", except: [dan.id] })
        // Viewers never get the audience or the counts.
        const asBen = (yield* s.feed(ben.id)).rings[0]!.stories[0]!
        expect(asBen).toMatchObject({ audience: null, viewCount: 0, reactionCount: 0, viewed: false })
      }),
  )

  it.effect("Close friends follows the list as it is now", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const [ann, ben, cat] = [yield* person("ann"), yield* person("ben"), yield* person("cat")]
      yield* addContacts(ann.id, ben.id, cat.id)
      yield* s.setCloseFriends(ann.id, [ben.id, ann.id, ben.id])
      expect((yield* s.feed(ann.id)).settings.closeFriends).toEqual([ben.id])
      const story = yield* s.post(ann.id, text({ _tag: "closeFriends" }))
      expect(story.closeFriends).toBe(true)
      expect(yield* seenBy(story.id, [ben.id, cat.id])).toEqual([ben.id])
      const feed = yield* s.feed(ben.id)
      expect(feed.rings[0]).toMatchObject({ unseen: true, closeFriends: true })

      const catSees = yield* listen(cat.id)
      const benSees = yield* listen(ben.id)
      yield* s.setCloseFriends(ann.id, [cat.id])
      yield* flush
      expect(yield* seenBy(story.id, [ben.id, cat.id])).toEqual([cat.id])
      expect(catSees.map((e) => e._tag)).toEqual(["StoryUpserted"])
      expect(benSees.map((e) => e._tag)).toEqual(["StoryRemoved"])
    }),
  )

  it.effect("selected people, and Groups the viewer shares with the poster", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const {
        people: [ann, ben, cat],
        group,
      } = yield* groupWith(["ann", "ben", "cat"])
      const dan = yield* person("dan")
      const picked = yield* s.post(ann!.id, text({ _tag: "selected", personIds: [dan.id, ann!.id] }))
      expect(picked.audience).toEqual({ _tag: "selected", personIds: [dan.id] })
      expect(yield* seenBy(picked.id, [ben!.id, dan.id])).toEqual([dan.id])

      const shared = yield* s.post(ann!.id, text({ _tag: "groups", groupIds: [group.id] }))
      expect(yield* seenBy(shared.id, [ben!.id, cat!.id, dan.id])).toEqual([ben!.id, cat!.id])

      // The poster must be in every Group they list.
      const other = yield* GroupService
      const { group: theirs } = yield* other.create(dan.id, "Theirs", "general", [])
      expect(
        yield* Effect.flip(s.post(ann!.id, text({ _tag: "groups", groupIds: [group.id, theirs.id as GroupId] }))),
      ).toMatchObject({ _tag: "Forbidden" })
      expect(yield* Effect.flip(s.post(ann!.id, text(null)))).toMatchObject({ _tag: "Invalid" })

      // Leaving the Group ends it.
      yield* other.leave(cat!.id, group.id)
      expect(yield* seenBy(shared.id, [ben!.id, cat!.id])).toEqual([ben!.id])
    }),
  )

  it.effect("a Group story needs ManageGroup and goes to every member; admins see who watched", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const {
        people: [owner, admin, member],
        group,
      } = yield* groupWith(["owner", "admin", "member"])
      yield* makeAdmin(group.id, admin!.id)
      const outsider = yield* person("outsider")
      const asGroup = { groupId: group.id }

      expect(yield* Effect.flip(s.post(member!.id, text(null, asGroup)))).toMatchObject({ _tag: "Forbidden" })
      const story = yield* s.post(admin!.id, text({ _tag: "closeFriends" }, asGroup))
      // A Group story has no audience, whatever was sent.
      expect(story).toMatchObject({ owner: { _tag: "group", groupId: group.id }, authorId: admin!.id, audience: null })
      expect(yield* seenBy(story.id, [owner!.id, admin!.id, member!.id, outsider.id])).toEqual([
        owner!.id,
        admin!.id,
        member!.id,
      ])

      yield* s.view(member!.id, story.id)
      yield* s.react(member!.id, story.id, "🔥")
      const asMember = (yield* s.feed(member!.id)).rings[0]!.stories[0]!
      expect(asMember).toMatchObject({ audience: null, viewCount: 0, viewed: true, myReaction: "🔥" })
      // The owner holds ManageGroup too, so they see the numbers and the list.
      const asOwner = (yield* s.feed(owner!.id)).rings[0]!.stories[0]!
      expect(asOwner).toMatchObject({ viewCount: 1, reactionCount: 1, audience: null })
      expect(yield* s.viewers(owner!.id, story.id, 0, 10)).toMatchObject([{ personId: member!.id, reaction: "🔥" }])
      expect(yield* Effect.flip(s.viewers(member!.id, story.id, 0, 10))).toMatchObject({ _tag: "Forbidden" })
      expect(yield* Effect.flip(s.viewers(outsider.id, story.id, 0, 10))).toMatchObject({ _tag: "NotFound" })
      // Only a member or admin may delete: the poster or ManageGroup.
      expect(yield* Effect.flip(s.delete(member!.id, story.id))).toMatchObject({ _tag: "Forbidden" })
      yield* s.delete(owner!.id, story.id)
      expect(yield* seenBy(story.id, [owner!.id, member!.id])).toEqual([])
      // A reply to a Group story is not a thing in v1.
      const again = yield* s.post(admin!.id, text(null, asGroup))
      expect(yield* Effect.flip(s.reply(member!.id, again.id, "hi", "client-reply-1"))).toMatchObject({
        _tag: "Invalid",
      })
    }),
  )

  it.effect("a block hides stories both ways, for every kind", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const blocks = yield* BlocksService
      const {
        people: [ann, ben, cat],
        group,
      } = yield* groupWith(["ann", "ben", "cat"])
      yield* addContacts(ann!.id, ben!.id, cat!.id)
      yield* addContacts(ben!.id, ann!.id)
      const mine = yield* s.post(ann!.id, text(contacts()))
      const bens = yield* s.post(ben!.id, text(contacts()))
      const forGroup = yield* s.post(ann!.id, text(null, { groupId: group.id }))
      expect(yield* seenBy(mine.id, [ben!.id, cat!.id])).toEqual([ben!.id, cat!.id])

      yield* blocks.add(ben!.id, ann!.id)
      expect(yield* seenBy(mine.id, [ben!.id, cat!.id])).toEqual([cat!.id])
      expect(yield* seenBy(bens.id, [ann!.id])).toEqual([])
      expect(yield* seenBy(forGroup.id, [ben!.id, cat!.id])).toEqual([cat!.id])
      // They can't open it either, nor react or reply.
      expect(yield* Effect.flip(s.view(ben!.id, mine.id))).toMatchObject({ _tag: "NotFound" })
      expect(yield* Effect.flip(s.react(ben!.id, mine.id, "👍"))).toMatchObject({ _tag: "NotFound" })
      yield* blocks.remove(ben!.id, ann!.id)
      expect(yield* seenBy(mine.id, [ben!.id])).toEqual([ben!.id])
    }),
  )

  it.effect(
    "live events honour blocks: not for a blocked Group admin, nor a blocked person added to Close friends",
    () =>
      Effect.gen(function* () {
        const s = yield* StoryService
        const blocks = yield* BlocksService
        const {
          people: [owner, admin, member],
          group,
        } = yield* groupWith(["owner", "admin", "member"])
        yield* makeAdmin(group.id, admin!.id)
        // The poster blocked the Group's owner, who holds ManageGroup there.
        yield* blocks.add(admin!.id, owner!.id)
        const ownerSees = yield* listen(owner!.id)
        const memberSees = yield* listen(member!.id)
        yield* s.post(admin!.id, text(null, { groupId: group.id }))
        yield* flush
        expect(ownerSees).toEqual([])
        expect(memberSees.map((e) => e._tag)).toEqual(["StoryUpserted"])

        // A person story for Close friends; someone I blocked joins the list and still hears nothing.
        const cat = yield* person("cat")
        yield* blocks.add(admin!.id, cat.id)
        const catSees = yield* listen(cat.id)
        yield* s.post(admin!.id, text({ _tag: "closeFriends" }))
        yield* s.setCloseFriends(admin!.id, [cat.id])
        yield* flush
        expect(catSees.filter((e) => e._tag === "StoryUpserted")).toEqual([])
      }),
  )

  it.effect("a story is alive until it expires; the profile keeps kept ones and the archive keeps all of mine", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* addContacts(ann.id, ben.id)
      const plain = yield* s.post(ann.id, text(contacts(), { hours: 6 as StoryHours }))
      const kept = yield* s.post(ann.id, text(contacts(), { hours: 6 as StoryHours, keepOnProfile: true }))
      const long = yield* s.post(ann.id, text(contacts(), { hours: 48 as StoryHours }))
      const owner = { _tag: "person", personId: ann.id } as const
      expect(yield* s.profile(ben.id, owner, 0, 10)).toEqual([])

      yield* TestClock.adjust("7 hours")
      expect(yield* seenBy(plain.id, [ann.id, ben.id])).toEqual([])
      expect(yield* seenBy(kept.id, [ann.id, ben.id])).toEqual([])
      expect(yield* seenBy(long.id, [ann.id, ben.id])).toEqual([ann.id, ben.id])
      expect((yield* s.profile(ben.id, owner, 0, 10)).map((x) => x.id)).toEqual([kept.id])
      expect((yield* s.archive(ann.id, 0, 10)).map((x) => x.id)).toEqual([kept.id, plain.id])
      // Opening and reacting need it alive.
      expect(yield* Effect.flip(s.view(ben.id, plain.id))).toMatchObject({ _tag: "NotFound" })
      expect(yield* Effect.flip(s.react(ben.id, kept.id, "👍"))).toMatchObject({ _tag: "NotFound" })

      // Not kept any more: the profile drops it; the archive keeps it.
      yield* s.keep(ann.id, kept.id, false)
      expect(yield* s.profile(ben.id, owner, 0, 10)).toEqual([])
      expect((yield* s.archive(ann.id, 0, 10)).map((x) => x.id)).toEqual([kept.id, plain.id])
      // A kept story still follows the audience: someone who left Contacts no longer sees it.
      yield* s.keep(ann.id, plain.id, true)
      yield* (yield* ContactsService).remove(ann.id, ben.id)
      expect(yield* s.profile(ben.id, owner, 0, 10)).toEqual([])
      // Deleted ones are gone from the archive.
      yield* s.delete(ann.id, plain.id)
      expect((yield* s.archive(ann.id, 0, 10)).map((x) => x.id)).toEqual([kept.id])
    }),
  )

  it.effect("views and reactions count for the poster only, once per person, and the poster hears about each", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const [ann, ben, cat] = [yield* person("ann"), yield* person("ben"), yield* person("cat")]
      yield* addContacts(ann.id, ben.id, cat.id)
      const story = yield* s.post(ann.id, text(contacts()))
      const annSees = yield* listen(ann.id)
      const benSees = yield* listen(ben.id)

      yield* s.view(ben.id, story.id)
      yield* s.view(ben.id, story.id)
      yield* s.view(ann.id, story.id)
      yield* flush
      // The first view only: ann's own never counts, and a second view changes nothing.
      expect(annSees.map((e) => e._tag)).toEqual(["StoryUpserted"])
      expect(annSees[0]).toMatchObject({ story: { viewCount: 1, reactionCount: 0 } })
      expect(benSees[0]).toMatchObject({ story: { viewed: true, viewCount: 0 } })

      const reacted = yield* s.react(ben.id, story.id, "❤️")
      expect(reacted).toMatchObject({ myReaction: "❤️", viewed: true })
      yield* s.react(cat.id, story.id, "👍")
      const own = (yield* s.feed(ann.id)).mine.stories[0]!
      expect(own).toMatchObject({ viewCount: 2, reactionCount: 2, viewed: true })
      expect((yield* s.viewers(ann.id, story.id, 0, 10)).map((v) => [v.personId, v.reaction]).sort()).toEqual(
        [
          [ben.id, "❤️"],
          [cat.id, "👍"],
        ].sort(),
      )
      // Taking the reaction back keeps the view.
      yield* s.react(ben.id, story.id, null)
      const after = (yield* s.feed(ann.id)).mine.stories[0]!
      expect(after).toMatchObject({ viewCount: 2, reactionCount: 1 })
      expect((yield* s.feed(ben.id)).rings[0]!.stories[0]).toMatchObject({ viewed: true, myReaction: null })
      expect(yield* Effect.flip(s.react(ann.id, story.id, "👍"))).toMatchObject({ _tag: "Invalid" })
    }),
  )

  it.effect("a reply is a message in the 1:1 Chat with the story set, and a resend returns the first", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const messages = yield* MessageService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* addContacts(ann.id, ben.id)
      const story = yield* s.post(ann.id, text(contacts()))
      const annSees = yield* listen(ann.id)

      const first = yield* s.reply(ben.id, story.id, "love it", "reply-client-1")
      const again = yield* s.reply(ben.id, story.id, "love it", "reply-client-1")
      expect(again.id).toBe(first.id)
      expect(first).toMatchObject({
        authorId: ben.id,
        body: "love it",
        story: { storyId: story.id, owner: { _tag: "person", personId: ann.id }, expired: false, reaction: null },
      })
      expect(first.story!.content).toEqual({ _tag: "text", text: "hello", background: 1 })
      yield* flush
      expect(annSees.some((e) => e._tag === "MessageUpserted" && e.message.id === first.id)).toBe(true)

      const history = yield* messages.list(ann.id, first.conversationId, null, 10)
      expect(history.map((m) => [m.body, m.story?.storyId])).toEqual([["love it", story.id]])
      // The reply counts as a view.
      expect((yield* s.feed(ann.id)).mine.stories[0]).toMatchObject({ viewCount: 1 })
      expect(yield* Effect.flip(s.reply(ann.id, story.id, "me", "reply-client-2"))).toMatchObject({ _tag: "Invalid" })

      // After the story expires the message keeps its quote, without the content.
      yield* TestClock.adjust("25 hours")
      const old = (yield* messages.list(ann.id, first.conversationId, null, 10))[0]!
      expect(old.story).toMatchObject({ storyId: story.id, content: null, expired: true })
      expect(yield* Effect.flip(s.reply(ben.id, story.id, "late", "reply-client-3"))).toMatchObject({
        _tag: "NotFound",
      })
    }),
  )

  it.effect("a kept story still shows in the quote while the reader may see it", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const messages = yield* MessageService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* addContacts(ann.id, ben.id)
      const story = yield* s.post(ann.id, text(contacts(), { hours: 6 as StoryHours, keepOnProfile: true }))
      const reply = yield* s.reply(ben.id, story.id, "nice", "reply-client-4")
      yield* TestClock.adjust("7 hours")
      expect((yield* messages.list(ben.id, reply.conversationId, null, 5))[0]!.story).toMatchObject({
        expired: false,
        content: { _tag: "text" },
      })
      yield* (yield* ContactsService).remove(ann.id, ben.id)
      expect((yield* messages.list(ben.id, reply.conversationId, null, 5))[0]!.story).toMatchObject({
        expired: true,
        content: null,
      })
      // The poster still sees what they posted.
      expect((yield* messages.list(ann.id, reply.conversationId, null, 5))[0]!.story).toMatchObject({ expired: false })
      yield* s.delete(ann.id, story.id)
      expect((yield* messages.list(ann.id, reply.conversationId, null, 5))[0]!.story).toMatchObject({
        storyId: story.id,
        expired: true,
        content: null,
      })
    }),
  )

  it.effect("reacting to a person's story posts an empty message with the reaction; a new emoji posts again", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const messages = yield* MessageService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* addContacts(ann.id, ben.id)
      const story = yield* s.post(ann.id, text(contacts()))
      yield* s.react(ben.id, story.id, "❤️")
      yield* s.react(ben.id, story.id, "❤️")
      yield* s.react(ben.id, story.id, "🔥")
      yield* s.react(ben.id, story.id, null)
      const chat = (yield* (yield* ConversationService).openChat(ben.id, ann.id)).id
      const history = yield* messages.list(ben.id, chat, null, 10)
      expect(history.map((m) => [m.authorId, m.body, m.story?.reaction])).toEqual([
        [ben.id, "", "❤️"],
        [ben.id, "", "🔥"],
      ])
      // Only the internal path may send an empty body.
      expect(
        yield* Effect.flip(
          messages.send({
            conversationId: chat,
            authorId: ben.id,
            body: "",
            clientId: null,
            threadRootId: null,
            alsoSentToRoom: false,
          }),
        ),
      ).toMatchObject({ _tag: "Invalid" })
      // A person who takes no new Chats still gets the reaction recorded, without a message.
      const cat = yield* person("cat")
      yield* addContacts(cat.id, ben.id)
      yield* (yield* PrivacySettingsService).set(cat.id, "messages", { base: "nobody", allow: [], deny: [] })
      const quiet = yield* s.post(cat.id, text(contacts()))
      expect(yield* s.react(ben.id, quiet.id, "👍")).toMatchObject({ myReaction: "👍" })
    }),
  )

  it.effect("media: my own photo or a short video; story media opens for whoever may see the story", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const [ann, ben, cat] = [yield* person("ann"), yield* person("ben"), yield* person("cat")]
      yield* addContacts(ann.id, ben.id)
      const pic = yield* photo(ann.id)
      const content = { _tag: "media", mediaId: pic } as const
      const mediaStory = (id: PersonId, c: PostStory["content"], extra: Partial<PostStory> = {}) =>
        s.post(id, text(contacts(), { content: c, caption: "look", ...extra }))

      expect(yield* Effect.flip(mediaStory(ben.id, content))).toMatchObject({ _tag: "NotFound" })
      expect(
        yield* Effect.flip(mediaStory(ann.id, { _tag: "media", mediaId: yield* video(ann.id, 61_000) })),
      ).toMatchObject({ _tag: "Invalid" })
      expect(
        yield* Effect.flip(mediaStory(ann.id, { _tag: "media", mediaId: yield* video(ann.id, undefined) })),
      ).toMatchObject({ _tag: "Invalid" })
      const file = yield* (yield* MediaService).upload(ann.id, "application/pdf", new Uint8Array([1, 2]), {
        name: "a.pdf",
      })
      expect(yield* Effect.flip(mediaStory(ann.id, { _tag: "media", mediaId: file.id }))).toMatchObject({
        _tag: "Invalid",
      })

      expect(yield* canOpen(ben.id, pic)).toBe(false)
      const story = yield* mediaStory(ann.id, content, { hours: 6 as StoryHours, keepOnProfile: true })
      expect(story.content).toMatchObject({ _tag: "media", media: { id: pic, kind: "image" } })
      const clip = yield* mediaStory(ann.id, { _tag: "media", mediaId: yield* video(ann.id, 60_000) })
      expect(clip.content).toMatchObject({ media: { kind: "video" } })
      expect(yield* canOpen(ann.id, pic)).toBe(true)
      expect(yield* canOpen(ben.id, pic)).toBe(true)
      expect(yield* canOpen(cat.id, pic)).toBe(false)

      // Expired but kept: still on the profile, so still readable by those who may see it; not by others.
      yield* TestClock.adjust("7 hours")
      expect(yield* canOpen(ben.id, pic)).toBe(true)
      expect(yield* canOpen(cat.id, pic)).toBe(false)
      yield* s.keep(ann.id, story.id, false)
      expect(yield* canOpen(ben.id, pic)).toBe(false)
      expect(yield* canOpen(ann.id, pic)).toBe(true)
    }),
  )

  it.effect("media of a deleted story, or one a block hides, is closed", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* addContacts(ann.id, ben.id)
      const pic = yield* photo(ann.id)
      const story = yield* s.post(ann.id, text(contacts(), { content: { _tag: "media", mediaId: pic } }))
      expect(yield* canOpen(ben.id, pic)).toBe(true)
      yield* (yield* BlocksService).add(ann.id, ben.id)
      expect(yield* canOpen(ben.id, pic)).toBe(false)
      yield* (yield* BlocksService).remove(ann.id, ben.id)
      yield* s.delete(ann.id, story.id)
      expect(yield* canOpen(ben.id, pic)).toBe(false)
    }),
  )

  it.effect("the feed: mine first (even empty), unseen before seen, newest first, hidden apart", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const [me, ann, ben, cat] = [
        yield* person("me"),
        yield* person("ann"),
        yield* person("ben"),
        yield* person("cat"),
      ]
      yield* addContacts(ann.id, me.id)
      yield* addContacts(ben.id, me.id)
      yield* addContacts(cat.id, me.id)
      expect((yield* s.feed(me.id)).mine).toMatchObject({ stories: [], unseen: false })
      yield* s.post(ann.id, text(contacts()))
      yield* TestClock.adjust("1 minute")
      const b = yield* s.post(ben.id, text(contacts()))
      yield* TestClock.adjust("1 minute")
      const c1 = yield* s.post(cat.id, text(contacts()))
      yield* TestClock.adjust("1 minute")
      const c2 = yield* s.post(cat.id, text(contacts()))
      const owners = (f: { rings: ReadonlyArray<{ owner: unknown }> }) =>
        f.rings.map((r) => (r.owner as { personId: string }).personId)

      let feed = yield* s.feed(me.id)
      expect(owners(feed)).toEqual([cat.id, ben.id, ann.id])
      expect(feed.rings[0]!.stories.map((x) => x.id)).toEqual([c1.id, c2.id])

      yield* s.view(me.id, b.id)
      feed = yield* s.feed(me.id)
      expect(owners(feed)).toEqual([cat.id, ann.id, ben.id])
      expect(feed.rings.map((r) => r.unseen)).toEqual([true, true, false])

      yield* s.hide(me.id, { _tag: "person", personId: cat.id }, true)
      feed = yield* s.feed(me.id)
      expect(owners(feed)).toEqual([ann.id, ben.id])
      expect(feed.hidden.map((r) => (r.owner as { personId: string }).personId)).toEqual([cat.id])
      expect(feed.settings.hidden).toEqual([{ _tag: "person", personId: cat.id }])
      yield* s.hide(me.id, { _tag: "person", personId: cat.id }, false)
      expect((yield* s.feed(me.id)).hidden).toEqual([])

      const mine = yield* s.setEnabled(me.id, false)
      expect(mine.enabled).toBe(false)
      expect((yield* s.feed(me.id)).settings.enabled).toBe(false)
    }),
  )

  it.effect("settings changes reach my other sessions", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const [me, other] = [yield* person("me"), yield* person("other")]
      const mine = yield* listen(me.id)
      const theirs = yield* listen(other.id)
      yield* s.setEnabled(me.id, false)
      yield* s.hide(me.id, { _tag: "person", personId: other.id }, true)
      yield* flush
      expect(mine.map((e) => e._tag)).toEqual(["StorySettingsChanged", "StorySettingsChanged"])
      expect(mine[1]).toMatchObject({ settings: { enabled: false, hidden: [{ personId: other.id }] } })
      expect(theirs).toEqual([])
    }),
  )

  it.effect("posting and deleting tell exactly the people who may see it; MAX_ACTIVE_STORIES caps an owner", () =>
    Effect.gen(function* () {
      const s = yield* StoryService
      const [ann, ben, cat] = [yield* person("ann"), yield* person("ben"), yield* person("cat")]
      yield* addContacts(ann.id, ben.id)
      const benSees = yield* listen(ben.id)
      const catSees = yield* listen(cat.id)
      const annSees = yield* listen(ann.id)
      const story = yield* s.post(ann.id, text(contacts()))
      yield* flush
      expect(benSees).toMatchObject([{ _tag: "StoryUpserted", story: { id: story.id, audience: null } }])
      expect(annSees).toMatchObject([{ _tag: "StoryUpserted", story: { id: story.id, audience: contacts() } }])
      expect(catSees).toEqual([])
      yield* s.keep(ann.id, story.id, true)
      yield* s.delete(ann.id, story.id)
      yield* flush
      expect(benSees.map((e) => e._tag)).toEqual(["StoryUpserted", "StoryUpserted", "StoryRemoved"])
      expect(benSees[2]).toMatchObject({ storyId: story.id, owner: { _tag: "person", personId: ann.id } })
      expect(catSees).toEqual([])
      // Only the poster deletes a person's story.
      const other = yield* s.post(ann.id, text(contacts()))
      expect(yield* Effect.flip(s.delete(ben.id, other.id))).toMatchObject({ _tag: "Forbidden" })
      expect(yield* Effect.flip(s.delete(cat.id, other.id))).toMatchObject({ _tag: "NotFound" })

      for (let i = 1; i < MAX_ACTIVE_STORIES; i++) yield* s.post(ann.id, text(contacts()))
      expect(yield* Effect.flip(s.post(ann.id, text(contacts())))).toMatchObject({ _tag: "Invalid" })
      // Another owner is not affected.
      yield* s.post(ben.id, text(contacts()))
    }),
  )
})
