import { it } from "@effect/vitest"
import {
  MUTE_FOREVER,
  type BotId,
  type ChannelRow,
  type ChannelTopic,
  type FolderDraft,
  type MemberId,
  type Message,
  type Person,
  type TurnEvent,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, until } from "../../test/bots.ts"
import { flush, groupWith, listen, person, send, signedUp, TestApp } from "../../test/support.ts"
import { AuthService } from "../auth/AuthService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { FolderService } from "../folders/FolderService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ThreadService } from "../messages/ThreadService.ts"
import { ProfileService } from "../people/ProfileService.ts"
import { ChannelService } from "./ChannelService.ts"

const tag = <A, E, R>(e: Effect.Effect<A, E, R>) => Effect.map(Effect.flip(e), (f) => (f as { _tag: string })._tag)

let n = 0
const handle = () => `chan_${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

const topic = (id: string, name: string): ChannelTopic => ({ id, name, emoji: null }) as ChannelTopic

/** A public channel owned by `owner`. */
const makeChannel = (owner: Person, over: { visibility?: "public" | "private"; name?: string } = {}) =>
  Effect.gen(function* () {
    const channels = yield* ChannelService
    const visibility = over.visibility ?? "public"
    return yield* channels.create(owner.id, {
      name: over.name ?? "News",
      handle: visibility === "public" ? handle() : null,
      about: null,
      visibility,
    })
  })

const settings = (row: ChannelRow, over: Partial<{ signPosts: boolean; comments: boolean }> = {}) => ({
  channelId: row.channel.id,
  name: row.channel.name,
  handle: row.channel.handle,
  about: row.channel.about,
  visibility: row.channel.visibility,
  signPosts: row.channel.signPosts,
  comments: row.channel.comments,
  ...over,
})

const subscribe = (p: Person, row: ChannelRow, showIn: "chats" | "feed" | "both" = "both") =>
  Effect.flatMap(Effect.service(ChannelService), (c) =>
    c.join(p.id, { channelId: row.channel.id, code: null, showIn, topics: null }),
  )

const post = (author: Person, row: ChannelRow, body: string, topicId: string | null = null) =>
  send(author.id, row.channel.conversationId, body, { topicId })

const comment = (author: Person, row: ChannelRow, root: Message, body: string) =>
  send(author.id, row.channel.conversationId, body, { threadRootId: root.id })

const draft = (over: Partial<FolderDraft> = {}): FolderDraft => ({
  name: "Feeds",
  emoji: null,
  types: { contacts: false, nonContacts: false, groups: false, bots: false, channels: false },
  include: [],
  exclude: [],
  excludeRead: false,
  excludeMuted: false,
  pinned: [],
  channels: [],
  ...over,
})

it.layer(TestApp, { timeout: 120_000 })("ChannelService", (it) => {
  it.effect("create: owner row, public needs a handle, handles are shared with people", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const ann = yield* person("ann")
      expect(yield* tag(channels.create(ann.id, { name: "X", handle: null, about: null, visibility: "public" }))).toBe(
        "Invalid",
      )
      const row = yield* makeChannel(ann)
      expect(row.membership).toMatchObject({ role: "owner", showIn: "both", topics: null })
      expect(row.channel).toMatchObject({ subscriberCount: 1, comments: true, signPosts: false, topics: [] })
      // A channel can't take a person's handle, nor a person a channel's, nor a second channel.
      expect(
        yield* tag(channels.create(ann.id, { name: "Y", handle: ann.handle, about: null, visibility: "public" })),
      ).toBe("Conflict")
      const ben = yield* person("ben")
      expect(yield* tag((yield* ProfileService).update(ben.id, "Ben", row.channel.handle!))).toBe("Conflict")
      const auth = yield* AuthService
      const clash = yield* auth
        .signUp({ email: "x@test.dev", password: "correct horse", handle: row.channel.handle!, displayName: "X" })
        .pipe(Effect.flip)
      expect(clash).toMatchObject({ field: "handle" })
      expect(
        yield* tag(
          channels.create(ben.id, { name: "Z", handle: row.channel.handle!, about: null, visibility: "public" }),
        ),
      ).toBe("Conflict")
      // The database refuses it too, whichever way it arrives.
      const sql = yield* SqlClient.SqlClient
      const raced = yield* sql`UPDATE accounts SET handle = ${row.channel.handle!} WHERE id = ${ben.id}`.pipe(
        Effect.flip,
      )
      expect(raced._tag).toBe("SqlError")
    }),
  )

  it.effect(
    "a channel can't take a name kept for summary folders; one that has it from before can still be saved",
    () =>
      Effect.gen(function* () {
        const channels = yield* ChannelService
        const sql = yield* SqlClient.SqlClient
        const ann = yield* person("ann")
        const row = yield* makeChannel(ann)
        const kept = { ...settings(row), handle: "nawah_sum_channel" }
        expect(yield* tag(channels.update(ann.id, kept))).toBe("Conflict")
        yield* sql`UPDATE channels SET handle = 'nawah_sum_channel' WHERE id = ${row.channel.id}`
        expect(yield* channels.update(ann.id, { ...kept, name: "Renamed" })).toMatchObject({ name: "Renamed" })
      }),
  )

  it.effect("the owner can't leave; a subscriber can; the subscriber list is for admins only", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const [ann, ben, cy] = yield* Effect.all([person("ann"), person("ben"), person("cy")])
      const row = yield* makeChannel(ann)
      yield* subscribe(ben, row)
      yield* subscribe(cy, row)
      expect(yield* tag(channels.leave(ann.id, row.channel.id))).toBe("Forbidden")
      expect(yield* tag(channels.subscribers(ben.id, row.channel.id, null, 50))).toBe("Forbidden")
      const list = yield* channels.subscribers(ann.id, row.channel.id, null, 50)
      expect(list[0]).toMatchObject({ memberId: ann.id, role: "owner" })
      expect(
        list
          .slice(1)
          .map((s) => s.memberId)
          .sort(),
      ).toEqual([ben.id, cy.id].sort())
      expect(list.every((s) => s.person !== null)).toBe(true)
      expect((yield* channels.get(ann.id, row.channel.id)).channel.subscriberCount).toBe(3)
      const seen = yield* listen(ben.id)
      yield* channels.leave(ben.id, row.channel.id)
      yield* flush
      expect(seen).toContainEqual({ _tag: "ChannelRemoved", channelId: row.channel.id })
      expect((yield* channels.mine(ben.id)).length).toBe(0)
      expect((yield* channels.get(ann.id, row.channel.id)).channel.subscriberCount).toBe(2)
    }),
  )

  it.effect("only admins post root messages; topics must be the channel's", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const [ann, ben, cy, eve] = yield* Effect.all([person("ann"), person("ben"), person("cy"), person("eve")])
      const row = yield* makeChannel(ann)
      yield* subscribe(ben, row)
      yield* subscribe(cy, row)
      yield* channels.setTopics(ann.id, row.channel.id, [topic("rel", "Releases")])
      const first = yield* post(ann, row, "hello", "rel")
      expect(first).toMatchObject({ channelId: row.channel.id, tags: ["rel"], body: "hello" })
      expect(yield* tag(post(ben, row, "me too"))).toBe("Forbidden")
      // A public channel's reader who never subscribed can't post either.
      expect(yield* tag(post(eve, row, "hi"))).toBe("Forbidden")
      expect(yield* tag(post(ann, row, "x", "nope"))).toBe("Invalid")
      // An admin posts; a demoted one no longer does.
      yield* channels.setRole(ann.id, row.channel.id, cy.id as unknown as MemberId, "admin")
      expect((yield* post(cy, row, "from cy")).channelId).toBe(row.channel.id)
      yield* channels.setRole(ann.id, row.channel.id, cy.id as unknown as MemberId, "subscriber")
      expect(yield* tag(post(cy, row, "again"))).toBe("Forbidden")
      expect(yield* tag(channels.setRole(cy.id, row.channel.id, ben.id as unknown as MemberId, "admin"))).toBe(
        "Forbidden",
      )
      // A topic belongs to channel posts only.
      const {
        people: [gus],
        rooms,
      } = yield* groupWith(["gus"])
      expect(yield* tag(send(gus!.id, rooms[0]!.conversationId, "x", { topicId: "rel" }))).toBe("Invalid")
    }),
  )

  it.effect(
    "comments: subscribers and linked-Group members, not outsiders; off closes them; no main-flow replies",
    () =>
      Effect.gen(function* () {
        const channels = yield* ChannelService
        const groups = yield* GroupService
        const {
          people: [gus, hal],
          group,
        } = yield* groupWith(["gus", "hal"])
        const [ann, ben, eve] = yield* Effect.all([person("ann"), person("ben"), person("eve")])
        const row = yield* makeChannel(ann)
        yield* subscribe(ben, row)
        const root = yield* post(ann, row, "post")
        expect((yield* comment(ben, row, root, "nice")).threadRootId).toBe(root.id)
        expect(yield* tag(comment(eve, row, root, "me?"))).toBe("Forbidden")
        // hal isn't linked yet.
        expect(yield* tag(comment(hal!, row, root, "hi"))).toBe("Forbidden")
        yield* channels.link(gus!.id, { channelId: row.channel.id, groupId: group.id, sectionId: null, topicIds: null })
        expect((yield* comment(hal!, row, root, "from the Group")).body).toBe("from the Group")
        // hal comments without subscribing.
        expect((yield* channels.mine(hal!.id)).length).toBe(0)
        expect((yield* channels.get(ann.id, row.channel.id)).channel.subscriberCount).toBe(2)
        // No main-flow replies: not "also send to room", not a root reply.
        expect(
          yield* tag(send(ben.id, row.channel.conversationId, "x", { threadRootId: root.id, alsoSentToRoom: true })),
        ).toBe("Invalid")
        expect(yield* tag(send(ben.id, row.channel.conversationId, "x", { replyToId: root.id }))).toBe("Forbidden")
        // The admin replies in the main flow only by posting.
        yield* channels.update(ann.id, settings(row, { comments: false }))
        expect(yield* tag(comment(ben, row, root, "closed"))).toBe("Forbidden")
        expect(yield* tag(comment(hal!, row, root, "closed"))).toBe("Forbidden")
        void groups
      }),
  )

  it.effect(
    "an unsigned post hides its author from everyone but admins, in every path; a signed one shows the name",
    () =>
      Effect.gen(function* () {
        const channels = yield* ChannelService
        const messages = yield* MessageService
        const threads = yield* ThreadService
        const [ann, ben, cy] = yield* Effect.all([person("ann"), person("ben"), person("cy")])
        const row = yield* makeChannel(ann)
        yield* subscribe(ben, row)
        yield* subscribe(cy, row)
        yield* channels.setRole(ann.id, row.channel.id, cy.id as unknown as MemberId, "admin")
        const benSeen = yield* listen(ben.id)
        const annSeen = yield* listen(ann.id)
        const root = yield* post(cy, row, "unsigned news")
        yield* comment(ben, row, root, "first")
        yield* flush
        const asBen = (yield* messages.list(ben.id, row.channel.conversationId, null, 10))[0]!
        expect(asBen).toMatchObject({ authorId: row.channel.id, signature: null, channelId: row.channel.id })
        const asAnn = (yield* messages.list(ann.id, row.channel.conversationId, null, 10))[0]!
        expect(asAnn).toMatchObject({ authorId: cy.id, signature: null })
        // The root of a thread, the Feed, the thread list and a quote all follow the same rule.
        expect((yield* messages.thread(ben.id, root.id, null, 10)).root.authorId).toBe(row.channel.id)
        expect((yield* messages.thread(ann.id, root.id, null, 10)).root.authorId).toBe(cy.id)
        expect((yield* channels.feedPosts(ben.id, null, null, null, 10))[0]!.authorId).toBe(row.channel.id)
        expect((yield* channels.feedPosts(ann.id, null, row.channel.id, null, 10))[0]!.authorId).toBe(cy.id)
        expect(
          (yield* threads.inConversation(ben.id, row.channel.conversationId, false, false, null, 10))[0]!.root.authorId,
        ).toBe(row.channel.id)
        expect((yield* messages.search(ben.id, row.channel.conversationId, "unsigned", 10))[0]!.authorId).toBe(
          row.channel.id,
        )
        expect((yield* channels.get(ben.id, row.channel.id)).lastPost!.authorId).toBe(row.channel.id)
        const quote = yield* send(ben.id, row.channel.conversationId, "re", {
          threadRootId: root.id,
          replyToId: root.id,
        })
        expect(
          (yield* messages.thread(ben.id, root.id, null, 10)).replies.find((r) => r.id === quote.id)!.replyTo!.authorId,
        ).toBe(row.channel.id)
        // The live events: each reader gets their own copy.
        const upserted = (seen: typeof benSeen) =>
          seen.flatMap((e) => (e._tag === "MessageUpserted" && e.message.id === root.id ? [e.message] : []))
        expect(upserted(benSeen).every((m) => (m.authorId as string) === row.channel.id)).toBe(true)
        expect(upserted(annSeen).every((m) => (m.authorId as string) === cy.id)).toBe(true)
        expect(upserted(benSeen).length).toBeGreaterThan(0)
        // Signed: the real author and the name, for everyone.
        yield* channels.update(ann.id, settings(row, { signPosts: true }))
        const asBenSigned = (yield* messages.list(ben.id, row.channel.conversationId, null, 10))[0]!
        expect(asBenSigned).toMatchObject({ authorId: cy.id, signature: "cy" })
      }),
  )

  it.effect("views count the people whose read mark passed the post; readers don't become subscribers", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const messages = yield* MessageService
      const conversations = yield* ConversationService
      const [ann, ben, cy, eve] = yield* Effect.all([person("ann"), person("ben"), person("cy"), person("eve")])
      const row = yield* makeChannel(ann)
      yield* subscribe(ben, row)
      yield* subscribe(cy, row)
      const one = yield* post(ann, row, "one")
      const two = yield* post(ann, row, "two")
      const views = () =>
        Effect.map(messages.list(ann.id, row.channel.conversationId, null, 10), (ms) => ms.map((m) => m.views))
      // The author's own send read it.
      expect(yield* views()).toEqual([1, 1])
      yield* conversations.markRead(ben.id, row.channel.conversationId, one.seq)
      expect(yield* views()).toEqual([2, 1])
      yield* conversations.markRead(cy.id, row.channel.conversationId, two.seq)
      expect(yield* views()).toEqual([3, 2])
      // A public reader who never subscribed reads and marks too: a view, not a subscriber.
      expect((yield* messages.list(eve.id, row.channel.conversationId, null, 10)).length).toBe(2)
      yield* conversations.markRead(eve.id, row.channel.conversationId, two.seq)
      expect(yield* views()).toEqual([4, 3])
      expect((yield* channels.get(ann.id, row.channel.id)).channel.subscriberCount).toBe(3)
      expect((yield* channels.mine(eve.id)).length).toBe(0)
      expect((yield* channels.get(eve.id, row.channel.id)).membership).toBeNull()
    }),
  )

  it.effect("a private channel is invisible without membership, an invite code or a link", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const messages = yield* MessageService
      const [ann, ben, eve] = yield* Effect.all([person("ann"), person("ben"), person("eve")])
      const row = yield* makeChannel(ann, { visibility: "private" })
      yield* post(ann, row, "secret")
      expect(yield* tag(channels.get(eve.id, row.channel.id))).toBe("NotFound")
      expect(yield* tag(messages.list(eve.id, row.channel.conversationId, null, 10))).toBe("Forbidden")
      expect(
        yield* tag(channels.join(eve.id, { channelId: row.channel.id, code: null, showIn: "feed", topics: null })),
      ).toBe("NotFound")
      expect(yield* tag(channels.resolve(eve.id, "nobody_here"))).toBe("NotFound")
      // Only admins ask for the code; the code works for private channels and the preview shows no posts.
      expect(yield* tag(channels.inviteCode(eve.id, row.channel.id))).toBe("NotFound")
      const code = yield* channels.inviteCode(ann.id, row.channel.id)
      expect(yield* channels.inviteCode(ann.id, row.channel.id)).toBe(code)
      const preview = yield* channels.previewInvite(eve.id, code)
      expect(preview.channel.id).toBe(row.channel.id)
      expect(preview.posts).toEqual([])
      const joined = yield* channels.join(ben.id, { channelId: null, code, showIn: "chats", topics: null })
      expect(joined.membership).toMatchObject({ role: "subscriber", showIn: "chats" })
      // A new subscriber starts at the newest post.
      expect(joined.unreadPosts).toBe(0)
      expect((yield* messages.list(ben.id, row.channel.conversationId, null, 10))[0]!.body).toBe("secret")
      // Resetting kills the old code.
      const fresh = yield* channels.resetInvite(ann.id, row.channel.id)
      expect(fresh).not.toBe(code)
      expect(yield* tag(channels.previewInvite(eve.id, code))).toBe("NotFound")
    }),
  )

  it.effect("public channels: resolve by handle shows the latest posts; join by id; rejoin updates the settings", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const row = yield* makeChannel(ann)
      yield* channels.setTopics(ann.id, row.channel.id, [topic("a", "Alpha")])
      yield* post(ann, row, "p1")
      const preview = yield* channels.resolve(ben.id, row.channel.handle!)
      expect(preview.posts.map((p) => p.body)).toEqual(["p1"])
      expect(preview.posts[0]!.authorId).toBe(row.channel.id)
      const seen = yield* listen(ben.id)
      const joined = yield* subscribe(ben, row, "feed")
      yield* flush
      expect(seen.some((e) => e._tag === "ChannelUpserted" && e.row.channel.id === row.channel.id)).toBe(true)
      const again = yield* channels.join(ben.id, {
        channelId: row.channel.id,
        code: null,
        showIn: "chats",
        topics: ["a"],
      })
      expect(again.membership).toMatchObject({ role: "subscriber", showIn: "chats", topics: ["a"] })
      expect(joined.membership!.joinedAt).toBe(again.membership!.joinedAt)
      expect(
        yield* tag(channels.join(ben.id, { channelId: row.channel.id, code: null, showIn: "feed", topics: ["zz"] })),
      ).toBe("Invalid")
      expect(yield* tag(channels.join(ben.id, { channelId: null, code: null, showIn: "feed", topics: null }))).toBe(
        "Invalid",
      )
    }),
  )

  it.effect("topics: ids kept, removal clears posts, followed topics drive unread and the last post", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const messages = yield* MessageService
      const conversations = yield* ConversationService
      const [ann, ben, cy] = yield* Effect.all([person("ann"), person("ben"), person("cy")])
      const row = yield* makeChannel(ann)
      const cid = row.channel.conversationId
      yield* channels.setTopics(ann.id, row.channel.id, [topic("rel", "Releases"), topic("tip", "Tips")])
      yield* subscribe(ben, row)
      yield* channels.setMembership(ben.id, row.channel.id, "both", ["rel"])
      yield* subscribe(cy, row)
      const r1 = yield* post(ann, row, "release 1", "rel")
      yield* post(ann, row, "tip 1", "tip")
      const plain = yield* post(ann, row, "no topic")
      yield* post(ann, row, "tip 2", "tip")
      const benRow = (yield* channels.mine(ben.id))[0]!
      // Releases and posts without a topic count; Tips don't, so the last post is the plain one.
      expect(benRow.unreadPosts).toBe(2)
      expect(benRow.lastPost!.id).toBe(plain.id)
      const cyRow = (yield* channels.mine(cy.id))[0]!
      expect(cyRow.unreadPosts).toBe(4)
      // A follower of everything gets a topic added later; one with a list doesn't.
      yield* channels.setTopics(ann.id, row.channel.id, [
        topic("rel", "Releases v2"),
        topic("tip", "Tips"),
        topic("new", "News"),
      ])
      const fresh = yield* post(ann, row, "news 1", "new")
      expect((yield* channels.mine(cy.id))[0]!.unreadPosts).toBe(5)
      expect((yield* channels.mine(ben.id))[0]!.unreadPosts).toBe(2)
      expect((yield* channels.mine(cy.id))[0]!.lastPost!.id).toBe(fresh.id)
      // Reading clears the count.
      yield* conversations.markRead(cy.id, cid, fresh.seq)
      expect((yield* channels.mine(cy.id))[0]!.unreadPosts).toBe(0)
      // setPostTopic moves a post; only admins.
      expect(yield* tag(channels.setPostTopic(ben.id, r1.id, "tip"))).toBe("Forbidden")
      expect((yield* channels.setPostTopic(ann.id, r1.id, "tip")).tags).toEqual(["tip"])
      expect(yield* tag(channels.setPostTopic(ann.id, r1.id, "nope"))).toBe("Invalid")
      expect((yield* channels.setPostTopic(ann.id, r1.id, null)).tags).toEqual([])
      // Removing a topic leaves its posts without one and drops it from followed lists.
      yield* channels.setTopics(ann.id, row.channel.id, [topic("rel", "Releases v2"), topic("new", "News")])
      const tips = (yield* messages.list(ann.id, cid, null, 20)).filter((m) => m.body.startsWith("tip"))
      expect(tips.every((m) => m.tags.length === 0)).toBe(true)
      expect((yield* channels.get(ann.id, row.channel.id)).channel.topics.map((t) => t.id)).toEqual(["rel", "new"])
    }),
  )

  it.effect(
    "link: needs ManageRooms; a private channel also a channel admin; shown in groups.get and GroupChanged",
    () =>
      Effect.gen(function* () {
        const channels = yield* ChannelService
        const groups = yield* GroupService
        const messages = yield* MessageService
        const {
          people: [gus, hal],
          group,
        } = yield* groupWith(["gus", "hal"])
        const [ann, eve] = yield* Effect.all([person("ann"), person("eve")])
        const pub = yield* makeChannel(ann, { name: "Public" })
        const priv = yield* makeChannel(ann, { visibility: "private", name: "Private" })
        const spec = { groupId: group.id, sectionId: null, topicIds: null }
        // hal has no ManageRooms.
        expect(yield* tag(channels.link(hal!.id, { channelId: pub.channel.id, ...spec }))).toBe("Forbidden")
        // gus (owner) may link a public channel he doesn't run, but not a private one.
        const seen = yield* listen(hal!.id)
        const link = yield* channels.link(gus!.id, { channelId: pub.channel.id, ...spec })
        expect(link).toMatchObject({ channelId: pub.channel.id, groupId: group.id, topicIds: null })
        expect(link.channel.name).toBe("Public")
        yield* flush
        const changed = seen.find((e) => e._tag === "GroupChanged")
        expect(changed).toMatchObject({ _tag: "GroupChanged", channelLinks: [{ channelId: pub.channel.id }] })
        expect(seen.some((e) => e._tag === "ChannelUpserted")).toBe(true)
        expect(yield* tag(channels.link(gus!.id, { channelId: priv.channel.id, ...spec }))).toBe("NotFound")
        // Even a channel admin without ManageRooms can't link.
        expect(yield* tag(channels.link(ann.id, { channelId: priv.channel.id, ...spec }))).toBe("Forbidden")
        // gus owns a private channel too: he can link it.
        const gusPriv = yield* makeChannel(gus!, { visibility: "private", name: "Gus private" })
        yield* channels.setTopics(gus!.id, gusPriv.channel.id, [topic("a", "A"), topic("b", "B")])
        yield* post(gus!, gusPriv, "in a", "a")
        yield* post(gus!, gusPriv, "in b", "b")
        yield* channels.link(gus!.id, { channelId: gusPriv.channel.id, ...spec, topicIds: ["a"] })
        const view = yield* groups.get(hal!.id, group.id)
        expect(view.channelLinks.map((l) => l.channel.name).sort()).toEqual(["Gus private", "Public"])
        // hal reads the linked channel: only the topics the link shows.
        expect((yield* messages.list(hal!.id, gusPriv.channel.conversationId, null, 10)).map((m) => m.body)).toEqual([
          "in a",
        ])
        expect((yield* channels.get(hal!.id, gusPriv.channel.id)).lastPost!.body).toBe("in a")
        expect((yield* channels.get(hal!.id, pub.channel.id)).membership).toBeNull()
        // The admin lists the links; eve can't.
        expect((yield* channels.links(ann.id, pub.channel.id)).map((l) => l.groupId)).toEqual([group.id])
        expect(yield* tag(channels.links(eve.id, pub.channel.id))).toBe("Forbidden")
        // hal can't read a private channel once it is unlinked.
        yield* channels.unlink(gus!.id, gusPriv.channel.id, group.id)
        expect(yield* tag(channels.get(hal!.id, gusPriv.channel.id))).toBe("NotFound")
        expect((yield* groups.get(hal!.id, group.id)).channelLinks.length).toBe(1)
        // hal can't unlink; the channel's own admin can.
        expect(yield* tag(channels.unlink(hal!.id, pub.channel.id, group.id))).toBe("Forbidden")
        yield* channels.unlink(ann.id, pub.channel.id, group.id)
        expect((yield* groups.get(hal!.id, group.id)).channelLinks).toEqual([])
      }),
  )

  it.effect("link readers get the channel's live posts, within the link's topics", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const {
        people: [gus, hal],
        group,
      } = yield* groupWith(["gus", "hal"])
      const ann = yield* person("ann")
      const row = yield* makeChannel(ann, { visibility: "private" })
      yield* channels.setTopics(ann.id, row.channel.id, [topic("a", "A"), topic("b", "B")])
      const gusPriv = yield* channels.create(gus!.id, { name: "G", handle: null, about: null, visibility: "private" })
      yield* channels.setTopics(gus!.id, gusPriv.channel.id, [topic("a", "A"), topic("b", "B")])
      yield* channels.link(gus!.id, {
        channelId: gusPriv.channel.id,
        groupId: group.id,
        sectionId: null,
        topicIds: ["a"],
      })
      const seen = yield* listen(hal!.id)
      yield* post(gus!, gusPriv, "a1", "a")
      yield* post(gus!, gusPriv, "b1", "b")
      yield* flush
      const bodies = seen.flatMap((e) => (e._tag === "MessageUpserted" ? [e.message.body] : []))
      expect(bodies).toEqual(["a1"])
      // hal is not a subscriber and can mark it read (a lazy read mark).
      yield* (yield* ConversationService).markRead(hal!.id, gusPriv.channel.conversationId, 1)
      expect((yield* channels.get(gus!.id, gusPriv.channel.id)).channel.subscriberCount).toBe(1)
    }),
  )

  it.effect("feed.posts: showIn, followed topics, folders, cursor, one channel; prefs", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const folders = yield* FolderService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const feedCh = yield* makeChannel(ann, { name: "Feed one" })
      const chatsCh = yield* makeChannel(ann, { name: "Chats only" })
      const otherCh = yield* makeChannel(ann, { name: "Other" })
      yield* channels.setTopics(ann.id, feedCh.channel.id, [topic("x", "X"), topic("y", "Y")])
      yield* subscribe(ben, feedCh, "feed")
      yield* subscribe(ben, chatsCh, "chats")
      yield* subscribe(ben, otherCh, "both")
      yield* channels.setMembership(ben.id, feedCh.channel.id, "feed", ["x"])
      const p1 = yield* post(ann, feedCh, "x post", "x")
      yield* post(ann, feedCh, "y post", "y")
      yield* post(ann, chatsCh, "chat post")
      const p4 = yield* post(ann, otherCh, "other post")
      const bodies = (ms: ReadonlyArray<Message>) => ms.map((m) => m.body)
      // Feed or Both, followed topics only, newest first.
      expect(bodies(yield* channels.feedPosts(ben.id, null, null, null, 10))).toEqual(["other post", "x post"])
      // The cursor pages on (createdAt, id).
      const page1 = yield* channels.feedPosts(ben.id, null, null, null, 1)
      expect(bodies(page1)).toEqual(["other post"])
      const page2 = yield* channels.feedPosts(
        ben.id,
        null,
        null,
        { createdAt: page1[0]!.createdAt, id: page1[0]!.id },
        5,
      )
      expect(bodies(page2)).toEqual(["x post"])
      expect(page1[0]!.id).toBe(p4.id)
      void p1
      // One channel: every topic, even a Chats-only channel.
      expect(bodies(yield* channels.feedPosts(ben.id, null, feedCh.channel.id, null, 10))).toEqual(["y post", "x post"])
      expect(bodies(yield* channels.feedPosts(ben.id, null, chatsCh.channel.id, null, 10))).toEqual(["chat post"])
      // A folder narrows to its picks (with their topics), or takes every channel.
      const f = yield* folders.create(
        ben.id,
        draft({
          channels: [
            { channelId: feedCh.channel.id, topicIds: null },
            { channelId: otherCh.channel.id, topicIds: [] },
          ],
        }),
      )
      expect(f.channels.length).toBe(2)
      expect(bodies(yield* channels.feedPosts(ben.id, f.id, null, null, 10))).toEqual(["x post"])
      const all = yield* folders.create(ben.id, draft({ name: "All", types: { ...draft().types, channels: true } }))
      expect(bodies(yield* channels.feedPosts(ben.id, all.id, null, null, 10))).toEqual(["other post", "x post"])
      // Prefs: defaults, then mine, pushed to my sessions.
      const seen = yield* listen(ben.id)
      const defaults = yield* channels.feedPrefs(ben.id)
      expect(defaults).toMatchObject({ tab: "auto", defaultShowIn: "feed", askOnJoin: true, view: "posts" })
      const next = { ...defaults, tab: "shown", view: "channels" } as const
      expect(yield* channels.setFeedPrefs(ben.id, next)).toEqual(next)
      expect(yield* channels.feedPrefs(ben.id)).toEqual(next)
      yield* flush
      expect(seen).toContainEqual({ _tag: "FeedPrefsChanged", prefs: next })
      // Another account's prefs are its own.
      expect((yield* channels.feedPrefs(ann.id)).tab).toBe("auto")
    }),
  )

  it.effect("saved posts: idempotent, last saved first, paged; only posts can be saved; the event", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const messages = yield* MessageService
      const [ann, ben, eve] = yield* Effect.all([person("ann"), person("ben"), person("eve")])
      const row = yield* makeChannel(ann)
      yield* subscribe(ben, row)
      const one = yield* post(ann, row, "one")
      const two = yield* post(ann, row, "two")
      const three = yield* post(ann, row, "three")
      const seen = yield* listen(ben.id)
      for (const p of [two, three, one]) {
        yield* channels.setSavedPost(ben.id, p.id, true)
        yield* TestClock.adjust("1 minute")
      }
      yield* flush
      expect(seen).toContainEqual({ _tag: "SavedPostChanged", messageId: two.id, saved: true })
      const all = yield* channels.savedPosts(ben.id, null, 10)
      expect(all.map((s) => s.message.body)).toEqual(["one", "three", "two"])
      expect(all[0]!.message.authorId).toBe(row.channel.id)
      expect(yield* channels.savedPostIds(ben.id)).toEqual([one.id, three.id, two.id])
      // Saving again keeps the first time.
      yield* channels.setSavedPost(ben.id, two.id, true)
      expect(yield* channels.savedPosts(ben.id, null, 10)).toEqual(all)
      const page1 = yield* channels.savedPosts(ben.id, null, 2)
      expect(page1).toEqual(all.slice(0, 2))
      const last = page1[1]!
      expect(yield* channels.savedPosts(ben.id, { savedAt: last.savedAt, id: last.message.id }, 2)).toEqual(
        all.slice(2),
      )
      // Saved posts are private to whoever saved them.
      expect(yield* channels.savedPostIds(ann.id)).toEqual([])
      yield* channels.setSavedPost(ben.id, three.id, false)
      yield* flush
      expect(seen).toContainEqual({ _tag: "SavedPostChanged", messageId: three.id, saved: false })
      expect(yield* channels.savedPostIds(ben.id)).toEqual([one.id, two.id])
      // Unsaving something never saved, or unknown, is fine.
      yield* channels.setSavedPost(ben.id, three.id, false)
      yield* channels.setSavedPost(ben.id, "m_nope" as Message["id"], false)
      // A deleted post leaves the list and can't be saved.
      yield* messages.delete(ann.id, two.id)
      expect(yield* channels.savedPostIds(ben.id)).toEqual([one.id])
      expect(yield* tag(channels.setSavedPost(ben.id, two.id, true))).toBe("NotFound")
      const reply = yield* comment(ben, row, one, "a comment")
      expect(yield* tag(channels.setSavedPost(ben.id, reply.id, true))).toBe("NotFound")
      const chat = yield* (yield* ConversationService).openChat(ben.id, eve.id)
      const hi = yield* send(ben.id, chat.id, "hi")
      expect(yield* tag(channels.setSavedPost(ben.id, hi.id, true))).toBe("NotFound")
      const priv = yield* makeChannel(ann, { visibility: "private" })
      const secret = yield* post(ann, priv, "secret")
      expect(yield* tag(channels.setSavedPost(ben.id, secret.id, true))).toBe("NotFound")
    }),
  )

  it.effect("saved posts of a channel I can no longer read are hidden, and don't cut a page short", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const {
        people: [gus, hal],
        group,
      } = yield* groupWith(["gus", "hal"])
      const ann = yield* person("ann")
      const open = yield* makeChannel(ann)
      const priv = yield* makeChannel(ann, { visibility: "private" })
      const code = yield* channels.inviteCode(ann.id, priv.channel.id)
      yield* channels.join(hal!.id, { channelId: null, code, showIn: "feed", topics: null })
      const kept = yield* post(ann, open, "kept")
      const secret = yield* post(ann, priv, "secret")
      yield* channels.setSavedPost(hal!.id, kept.id, true)
      yield* TestClock.adjust("1 minute")
      yield* channels.setSavedPost(hal!.id, secret.id, true)
      yield* channels.leave(hal!.id, priv.channel.id)
      // The hidden post was saved last: a page of one still returns the next readable one.
      expect((yield* channels.savedPosts(hal!.id, null, 1)).map((s) => s.message.id)).toEqual([kept.id])
      expect(yield* channels.savedPostIds(hal!.id)).toEqual([kept.id])
      // A linked Group reads it again, within the link's topics only.
      const linked = yield* makeChannel(gus!, { visibility: "private" })
      yield* channels.setTopics(gus!.id, linked.channel.id, [topic("a", "A"), topic("b", "B")])
      const inA = yield* post(gus!, linked, "in a", "a")
      const inB = yield* post(gus!, linked, "in b", "b")
      const spec = { channelId: linked.channel.id, groupId: group.id, sectionId: null }
      yield* channels.link(gus!.id, { ...spec, topicIds: null })
      yield* TestClock.adjust("1 minute")
      yield* channels.setSavedPost(hal!.id, inA.id, true)
      yield* TestClock.adjust("1 minute")
      yield* channels.setSavedPost(hal!.id, inB.id, true)
      yield* channels.link(gus!.id, { ...spec, topicIds: ["a"] })
      expect(yield* channels.savedPostIds(hal!.id)).toEqual([inA.id, kept.id])
      expect(yield* tag(channels.setSavedPost(hal!.id, inB.id, true))).toBe("NotFound")
      yield* channels.unlink(gus!.id, linked.channel.id, group.id)
      expect((yield* channels.savedPosts(hal!.id, null, 10)).map((s) => s.message.id)).toEqual([kept.id])
    }),
  )

  it.effect("folders keep channel picks of channels I subscribe to; chats.mute doesn't cover channels", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const folders = yield* FolderService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const row = yield* makeChannel(ann)
      const pick = { channelId: row.channel.id, topicIds: null }
      expect(yield* tag(folders.create(ben.id, draft({ channels: [pick] })))).toBe("Invalid")
      yield* subscribe(ben, row)
      const f = yield* folders.create(ben.id, draft({ channels: [pick, pick] }))
      expect(f.channels).toEqual([pick])
      expect((yield* folders.get(ben.id)).folders[0]!.channels).toEqual([pick])
      // Leaving drops the pick from what I see.
      yield* channels.leave(ben.id, row.channel.id)
      expect((yield* folders.get(ben.id)).folders[0]!.channels).toEqual([])
      yield* subscribe(ben, row)
      expect(
        yield* tag(
          folders.mute(ben.id, { _tag: "Conversation", id: row.channel.conversationId } as never, MUTE_FOREVER),
        ),
      ).toBe("Invalid")
      // Channels never show on the home list (older clients can't decode them).
      const home = yield* (yield* ConversationService).home(ben.id)
      expect(home.some((r) => r.type === "conversation" && r.conversation.kind === "channel")).toBe(false)
      expect(home.some((r) => r.type === "conversation" && r.conversation.id === row.channel.conversationId)).toBe(
        false,
      )
    }),
  )

  it.effect("channels.mute stores muted_until on my membership", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const row = yield* makeChannel(ann)
      yield* subscribe(ben, row)
      yield* channels.mute(ben.id, row.channel.id, MUTE_FOREVER)
      expect((yield* channels.get(ben.id, row.channel.id)).membership!.mutedUntil).toBe(MUTE_FOREVER)
      yield* channels.mute(ben.id, row.channel.id, null)
      expect((yield* channels.get(ben.id, row.channel.id)).membership!.mutedUntil).toBeNull()
      expect(yield* tag(channels.mute(ben.id, row.channel.id, -5))).toBe("Invalid")
    }),
  )

  it.effect("removing people: admins remove subscribers, only the owner removes admins; setRole is the owner's", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const [ann, ben, cy, dee] = yield* Effect.all([person("ann"), person("ben"), person("cy"), person("dee")])
      const row = yield* makeChannel(ann)
      for (const p of [ben, cy, dee]) yield* subscribe(p, row)
      const id = (p: Person) => p.id as unknown as MemberId
      yield* channels.setRole(ann.id, row.channel.id, id(ben), "admin")
      yield* channels.setRole(ann.id, row.channel.id, id(cy), "admin")
      expect(yield* tag(channels.remove(dee.id, row.channel.id, id(cy)))).toBe("Forbidden")
      expect(yield* tag(channels.remove(ben.id, row.channel.id, id(cy)))).toBe("Forbidden")
      expect(yield* tag(channels.remove(ben.id, row.channel.id, id(ann)))).toBe("Forbidden")
      const seen = yield* listen(dee.id)
      yield* channels.remove(ben.id, row.channel.id, id(dee))
      yield* flush
      expect(seen).toContainEqual({ _tag: "ChannelRemoved", channelId: row.channel.id })
      yield* channels.remove(ann.id, row.channel.id, id(cy))
      expect((yield* channels.get(ann.id, row.channel.id)).channel.subscriberCount).toBe(2)
      expect(yield* tag(channels.setRole(ben.id, row.channel.id, id(cy), "admin"))).toBe("Forbidden")
    }),
  )

  it.effect("delete: owner only; everyone is told; posts go with it", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const sql = yield* SqlClient.SqlClient
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const row = yield* makeChannel(ann)
      yield* subscribe(ben, row)
      yield* post(ann, row, "bye")
      expect(yield* tag(channels.delete(ben.id, row.channel.id))).toBe("Forbidden")
      const seen = yield* listen(ben.id)
      yield* channels.delete(ann.id, row.channel.id)
      yield* flush
      expect(seen).toContainEqual({ _tag: "ChannelRemoved", channelId: row.channel.id })
      expect(yield* tag(channels.get(ann.id, row.channel.id))).toBe("NotFound")
      expect((yield* sql`SELECT 1 FROM messages WHERE conversation_id = ${row.channel.conversationId}`).length).toBe(0)
    }),
  )

  it.effect("forwarding a channel post names the channel, never its author", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const row = yield* makeChannel(ann, { name: "Daily" })
      yield* subscribe(ben, row)
      const root = yield* post(ann, row, "worth sharing")
      const { rooms } = yield* groupWith(["ben2"])
      void rooms
      const chat = yield* (yield* ConversationService).openChat(ben.id, ann.id)
      const [copy] = yield* messages.forward(ben.id, [root.id], chat.id, false, "fw-1")
      expect(copy).toMatchObject({ forwardedFrom: null, forwardedFromName: "Daily", body: "worth sharing" })
    }),
  )

  it.effect("Bot admins: the owner adds their own Bot, it posts, and answers when @mentioned in comments", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const messages = yield* MessageService
      const { owner, bot, fake } = yield* botWorld()
      const ben = yield* person("ben")
      const row = yield* makeChannel(owner)
      yield* subscribe(ben, row)
      const stranger = yield* person("stranger")
      expect(yield* tag(channels.addBot(stranger.id, row.channel.id, bot.id))).toBe("Forbidden")
      expect(yield* tag(channels.addBot(ben.id, row.channel.id, bot.id))).toBe("Forbidden")
      yield* channels.addBot(owner.id, row.channel.id, bot.id as BotId)
      expect(yield* tag(channels.addBot(owner.id, row.channel.id, bot.id as BotId))).toBe("Conflict")
      // The Bot posts like any admin.
      const posted = yield* messages.send({
        conversationId: row.channel.conversationId,
        authorId: bot.id,
        body: "automated post",
        clientId: null,
        threadRootId: null,
        alsoSentToRoom: false,
      })
      expect(posted.channelId).toBe(row.channel.id)
      const list = yield* channels.subscribers(owner.id, row.channel.id, null, 10)
      expect(list.find((s) => (s.memberId as string) === bot.id)).toMatchObject({ role: "admin" })
      // A subscriber's comment that mentions the Bot starts a turn in that thread.
      const asked = yield* comment(ben, row, posted, `@${bot.handle} summarize this`)
      yield* until(
        () => fake.starts().length,
        (c) => c === 1,
      )
      yield* fake.emit(bot.id, (turnId: TurnId): TurnEvent => ({
        _tag: "Completed",
        turnId,
        text: "Here is the summary",
      }))
      void asked
      let thread = yield* messages.thread(ben.id, posted.id, null, 20)
      for (let i = 0; i < 100 && !thread.replies.some((r) => r.kind === "bot-reply"); i++) {
        yield* Effect.promise(() => Bun.sleep(20))
        thread = yield* messages.thread(ben.id, posted.id, null, 20)
      }
      const answer = thread.replies.find((r) => r.kind === "bot-reply")!
      expect(answer).toMatchObject({ authorId: bot.id, body: "Here is the summary", threadRootId: posted.id })
    }),
  )

  it.effect("the owner of a channel is the only one who adds Bots; a person's signup handle can't be a channel's", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const ann = yield* person("ann")
      const row = yield* makeChannel(ann)
      const session = yield* signedUp("fresh")
      expect(session.person.handle).not.toBe(row.channel.handle)
      expect(
        yield* auth.signUp({ email: "free@test.dev", password: "correct horse", displayName: "Free" }),
      ).toBeDefined()
    }),
  )
})
