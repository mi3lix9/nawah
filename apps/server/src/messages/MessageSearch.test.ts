import { it } from "@effect/vitest"
import { Invalid, type Message, type Person, type PersonId, type SearchCursor, searchText } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { groupWith, person, send, TestApp } from "../../test/support.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { ChatRequests } from "../conversations/ChatRequests.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { BanService } from "../groups/BanService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { OverwriteService } from "../groups/OverwriteService.ts"
import { BlocksService } from "../people/BlocksService.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { asMember } from "../util.ts"
import { HideService } from "./HideService.ts"
import { MessageSearch } from "./MessageSearch.ts"
import { MessageService } from "./MessageService.ts"

const find = (who: { id: PersonId }, query: string, before: SearchCursor | null = null, limit = 50) =>
  Effect.flatMap(Effect.service(MessageSearch), (s) => s.searchAll(who.id, query, before, limit))
const bodies = (who: { id: PersonId }, query: string) =>
  Effect.map(find(who, query), (page) => page.hits.map((h) => h.message.body))
const openChat = (a: Person, b: Person) =>
  Effect.flatMap(Effect.service(ConversationService), (c) => c.openInvitedChat(a.id, b.id))
/** A word no other test of this file writes. */
const word = () => `w${Math.random().toString(36).slice(2, 10)}`

it.layer(TestApp, { timeout: 120_000 })("MessageSearch", (it) => {
  it.effect("finds in Chats, Rooms and threads, newest first, with where and who", () =>
    Effect.gen(function* () {
      const w = word()
      const { people, rooms, group } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [Person, Person]
      const chat = yield* openChat(ann, ben)
      const cid = rooms[0]!.conversationId
      const root = yield* send(ann.id, cid, `${w} in the Room`)
      yield* send(ben.id, chat.id, `${w} in the Chat`)
      yield* send(ben.id, cid, `${w.toUpperCase()} in a thread`, { threadRootId: root.id })
      const page = yield* find(ann, ` ${w} `)
      expect(page.hits.map((h) => h.message.body)).toEqual([
        `${w.toUpperCase()} in a thread`,
        `${w} in the Chat`,
        `${w} in the Room`,
      ])
      expect(page.hits[1]).toMatchObject({
        conversation: { id: chat.id },
        title: null,
        groupName: null,
        withId: ben.id,
      })
      expect(page.hits[2]).toMatchObject({
        conversation: { kind: "room", groupId: group.id },
        title: "general",
        groupName: "Team",
        withId: null,
      })
      expect(page.members.people.map((p) => p.person.id).sort()).toEqual([ann.id, ben.id].sort())
      expect(page.next).toBeNull()
      expect(yield* Effect.flip(find(ann, " x "))).toBeInstanceOf(Invalid)
    }),
  )

  it.effect("matches as messages.search does: % and _ are letters, no deleted ones, no notices", () =>
    Effect.gen(function* () {
      const w = word()
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const chat = yield* openChat(ann, ben)
      yield* send(ann.id, chat.id, `${w} 100% done`)
      yield* send(ann.id, chat.id, `${w} 100 done`)
      const gone = yield* send(ann.id, chat.id, `${w} 100% gone`)
      yield* (yield* MessageService).delete(ann.id, gone.id)
      const one = yield* (yield* MessageService).search(ann.id, chat.id, `${w} 100%`, 50)
      expect(yield* bodies(ann, `${w} 100%`)).toEqual([`${w} 100% done`])
      expect(one.map((m) => m.body)).toEqual([`${w} 100% done`])
    }),
  )

  it.effect("not what I deleted only for me, in a Chat or a thread; the other person still finds it", () =>
    Effect.gen(function* () {
      const w = word()
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const chat = yield* openChat(ann, ben)
      const root = yield* send(ann.id, chat.id, `${w} root`)
      const reply = yield* send(ann.id, chat.id, `${w} reply`, { threadRootId: root.id })
      const secret = yield* send(ann.id, chat.id, `${w} secret`)
      yield* send(ann.id, chat.id, `${w} quoting`, { replyToId: secret.id })
      yield* (yield* HideService).hide(ben.id, [reply.id, secret.id])
      const page = yield* find(ben, w)
      expect(page.hits.map((h) => h.message.body)).toEqual([`${w} quoting`, `${w} root`])
      expect(JSON.stringify(page)).not.toContain("secret")
      expect(page.hits[1]!.message.replyCount).toBe(0)
      expect(yield* bodies(ann, w)).toHaveLength(4)
      // A page is full of what is left, not short by what is hidden.
      expect((yield* find(ben, w, null, 2)).hits).toHaveLength(2)
    }),
  )

  it.effect("a Chat request says that it is one, and a deleted one isn't found", () =>
    Effect.gen(function* () {
      const w = word()
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const chat = yield* (yield* ConversationService).openChat(ann.id, ben.id)
      yield* send(ann.id, chat.id, w)
      const request = { from: ann.id, to: ben.id }
      for (const p of [ann, ben]) expect((yield* find(p, w)).hits).toMatchObject([{ conversation: { request } }])
      yield* (yield* ChatRequests).delete(ben.id, chat.id)
      expect(yield* bodies(ben, w)).toEqual([])
      expect(yield* bodies(ann, w)).toEqual([w])
    }),
  )

  it.effect(
    "Arabic: hamza, tashkeel, tatweel, ة and ى don't have to match, here and in one chat; the text is shown as written",
    () =>
      Effect.gen(function* () {
        const w = word()
        const [ann, ben] = [yield* person("ann"), yield* person("ben")]
        const chat = yield* openChat(ann, ben)
        const said = ["أحمد", "إيمان", "آمنة", "مَرْحَبًا", "مرحـــبا", "المدرسة", "مستشفى", "Straße ÉCOLE"]
        for (const s of said) yield* send(ann.id, chat.id, `${w} ${s}`)
        const messages = yield* MessageService
        const one = (query: string) =>
          messages.search(ben.id, chat.id, query, 50).pipe(Effect.map((all) => all.map((m) => m.body)))
        for (const [query, found] of [
          ["احمد", ["أحمد"]],
          ["أحمد", ["أحمد"]],
          ["ايمان", ["إيمان"]],
          ["امنه", ["آمنة"]],
          ["مرحبا", ["مرحـــبا", "مَرْحَبًا"]],
          ["مَرحبا", ["مرحـــبا", "مَرْحَبًا"]],
          ["المدرسه", ["المدرسة"]],
          ["مستشفي", ["مستشفى"]],
          ["straße école", ["Straße ÉCOLE"]],
        ] as const) {
          expect(yield* bodies(ben, `${w} ${query}`)).toEqual(found.map((f) => `${w} ${f}`))
          expect(yield* one(`${w} ${query}`)).toEqual(found.map((f) => `${w} ${f}`))
        }
        // Nothing is left of it to look for: not everything.
        expect(yield* Effect.flip(find(ben, "ـــ"))).toBeInstanceOf(Invalid)
        expect(yield* Effect.flip(messages.search(ben.id, chat.id, "ـــ", 50))).toBeInstanceOf(Invalid)
        // The fake matches with the helper, the server with its SQL twin.
        const sql = yield* SqlClient.SqlClient
        for (const s of [...said, "ٱلرَّحْمٰنِ", "100% _done_ \\ ok", "ؤئء", "أ"]) {
          const [row] = yield* sql<{ text: string }>`SELECT nawah_search_text(${s}) AS text`
          expect(row!.text).toBe(searchText(s))
        }
      }),
  )

  it.effect("tries are limited: 60 a minute", () =>
    Effect.gen(function* () {
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* Effect.forEach(Array.from({ length: 60 }), () => find(ann, word()))
      expect(yield* Effect.flip(find(ann, word()))).toMatchObject({
        _tag: "RateLimited",
        retryAfterMs: expect.any(Number),
      })
      expect((yield* find(ben, word())).hits).toEqual([])
      yield* TestClock.adjust("1 minute")
      expect((yield* find(ann, word())).hits).toEqual([])
    }),
  )

  it.effect("pages with the cursor, each message once, also when many have the same time", () =>
    Effect.gen(function* () {
      const w = word()
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const chat = yield* openChat(ann, ben)
      const sent: Array<Message> = []
      for (let i = 0; i < 7; i++) sent.push(yield* send(ann.id, chat.id, `${w} ${i}`))
      const seen: Array<string> = []
      let before: SearchCursor | null = null
      for (let i = 0; i < 4; i++) {
        const page: Effect.Success<ReturnType<typeof find>> = yield* find(ann, w, before, 3)
        seen.push(...page.hits.map((h) => h.message.id))
        before = page.next
        if (before === null) break
      }
      expect(before).toBeNull()
      expect(seen).toEqual(sent.map((m) => m.id as string).reverse())
    }),
  )

  it.effect("nothing from chats of others, private Rooms, and Groups I left or am banned from", () =>
    Effect.gen(function* () {
      const w = word()
      const groups = yield* GroupService
      const { people, group, rooms } = yield* groupWith(["ann", "ben", "cat", "dan"])
      const [ann, ben, cat, dan] = people as [Person, Person, Person, Person]
      yield* send(ann.id, (yield* openChat(ann, ben)).id, `${w} between ann and ben`)
      const secret = yield* groups.createRoom(ann.id, group.id, "secret", null, null, null, {
        roleIds: [],
        memberIds: [asMember(ben.id)],
      })
      yield* send(ann.id, secret.conversationId, `${w} secret`)
      yield* send(ann.id, rooms[0]!.conversationId, `${w} general`)
      expect(yield* bodies(ben, w)).toHaveLength(3)
      for (const p of [cat, dan]) expect(yield* bodies(p, w)).toEqual([`${w} general`])
      yield* groups.leave(cat.id, group.id)
      yield* (yield* BanService).ban(ann.id, group.id, asMember(dan.id), null)
      for (const p of [cat, dan]) expect(yield* bodies(p, w)).toEqual([])
      // Ben loses the secret Room: its messages go at once.
      const overwrites = yield* OverwriteService
      yield* overwrites.set(ann.id, { kind: "room", id: secret.id }, { kind: "member", id: ben.id }, [], [])
      expect(yield* bodies(ben, w)).toEqual([`${w} general`, `${w} between ann and ben`])
    }),
  )

  it.effect("a Chat with someone blocked stays readable, as in messages.list, and they show as a block lets them", () =>
    Effect.gen(function* () {
      const w = word()
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const chat = yield* openChat(ann, ben)
      yield* send(ann.id, chat.id, `${w} before the block`)
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE person_status SET custom = ${JSON.stringify({ text: "At home" })}::jsonb WHERE person_id = ${ann.id}`
      yield* (yield* BlocksService).add(ann.id, ben.id)
      for (const p of [ann, ben]) {
        const listed = yield* (yield* MessageService).list(p.id, chat.id, null, 50)
        expect(yield* bodies(p, w)).toEqual(listed.map((m) => m.body))
      }
      const { members } = yield* find(ben, w)
      expect(members.people.find((p) => p.person.id === ann.id)!.status).toMatchObject({
        presence: "offline",
        custom: null,
      })
    }),
  )

  it.effect("Channels: subscribed ones, linked ones by topic; never one that turned private, or a stranger's", () =>
    Effect.gen(function* () {
      const w = word()
      const channels = yield* ChannelService
      const { people, group } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [Person, Person]
      const [sub, passer] = [yield* person("sub"), yield* person("passer")]
      const { channel } = yield* channels.create(ann.id, {
        name: "News",
        handle: `news${word()}`,
        about: null,
        visibility: "public",
      })
      const topics = [
        { id: "ui", name: "UI" },
        { id: "api", name: "API" },
      ]
      yield* channels.setTopics(ann.id, channel.id, topics as never)
      yield* channels.join(sub.id, { channelId: channel.id, code: null, showIn: "feed", topics: null })
      yield* send(ann.id, channel.conversationId, `${w} ui`, { topicId: "ui" })
      const api = yield* send(ann.id, channel.conversationId, `${w} api`, { topicId: "api" })
      yield* send(sub.id, channel.conversationId, `${w} comment on api`, { threadRootId: api.id })
      // Anyone may read a public Channel, but it isn't one of their chats.
      yield* (yield* ConversationService).markRead(passer.id, channel.conversationId, 1)
      expect(yield* bodies(passer, w)).toEqual([])
      const page = yield* find(sub, w)
      expect(page.hits.map((h) => h.message.body)).toEqual([`${w} comment on api`, `${w} api`, `${w} ui`])
      expect(page.hits[1]).toMatchObject({ title: "News", withId: null })
      // Posts are unsigned: who wrote them isn't told, in the message or in the page's people.
      expect(JSON.stringify(page)).not.toContain(ann.id)
      yield* channels.update(ann.id, {
        channelId: channel.id,
        name: "News",
        handle: null,
        about: null,
        visibility: "private",
        signPosts: false,
        comments: true,
      })
      expect(yield* bodies(passer, w)).toEqual([])
      expect(yield* bodies(ben, w)).toEqual([])
      yield* channels.link(ann.id, { channelId: channel.id, groupId: group.id, sectionId: null, topicIds: ["ui"] })
      expect(yield* bodies(ben, w)).toEqual([`${w} ui`])
      yield* channels.link(ann.id, { channelId: channel.id, groupId: group.id, sectionId: null, topicIds: null })
      expect(yield* bodies(ben, w)).toHaveLength(3)
    }),
  )

  it.effect("who hides their photo and presence hides them here too", () =>
    Effect.gen(function* () {
      const w = word()
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* send(ann.id, (yield* openChat(ann, ben)).id, w)
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE accounts SET photo_updated_at = 5 WHERE id = ${ann.id}`
      yield* (yield* PrivacySettingsService).set(ann.id, "photo", { base: "nobody", allow: [], deny: [] })
      const { members } = yield* find(ben, w)
      expect(members.people.find((p) => p.person.id === ann.id)!.person.photoUpdatedAt).toBeNull()
    }),
  )
})
