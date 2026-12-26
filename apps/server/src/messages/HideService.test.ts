import { it } from "@effect/vitest"
import type { ConversationId, HomeRow, LiveEvent, Message, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { flush, groupWith, listen, person, send, TestApp } from "../../test/support.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { FolderService } from "../folders/FolderService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { standings } from "../push/rules.ts"
import { HideService } from "./HideService.ts"
import { MessageService } from "./MessageService.ts"
import { PinService } from "./PinService.ts"
import { ThreadService } from "./ThreadService.ts"

const upserts = (seen: ReadonlyArray<LiveEvent>): Array<Message> =>
  seen.flatMap((e) => (e._tag === "MessageUpserted" ? [e.message] : []))

/** An accepted Chat of two people. */
const chat = Effect.gen(function* () {
  const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
  yield* (yield* ContactsService).add(ben.id, ann.id, null)
  const c = yield* (yield* ConversationService).openChat(ann.id, ben.id)
  return { ann, ben, cid: c.id }
})
const bodies = (me: PersonId, cid: ConversationId) =>
  Effect.flatMap(MessageService, (m) => m.list(me, cid, null, 50)).pipe(Effect.map((l) => l.map((m) => m.body)))
const rowOf = (me: PersonId, cid: ConversationId) =>
  Effect.flatMap(ConversationService, (c) => c.conversationRow(me, cid)).pipe(
    Effect.map((r) => r as Extract<HomeRow, { type: "conversation" }>),
  )

it.layer(TestApp, { timeout: 120_000 })("delete only for me", (it) => {
  it.effect(
    "the message goes from my list, search, preview and unread count; the other person sees no difference",
    () =>
      Effect.gen(function* () {
        const hides = yield* HideService
        const messages = yield* MessageService
        const { ann, ben, cid } = yield* chat
        yield* send(ann.id, cid, "first words")
        yield* (yield* ConversationService).markRead(ben.id, cid, 1)
        const secret = yield* send(ann.id, cid, "second words")
        expect((yield* rowOf(ben.id, cid)).unread).toBe(true)
        const [annSees, benSees] = [yield* listen(ann.id), yield* listen(ben.id)]
        yield* hides.hide(ben.id, [secret.id])
        yield* flush

        expect(yield* bodies(ben.id, cid)).toEqual(["first words"])
        expect((yield* messages.search(ben.id, cid, "words", 10)).map((m) => m.body)).toEqual(["first words"])
        const row = yield* rowOf(ben.id, cid)
        expect([row.lastMessage?.body, row.unread]).toEqual(["first words", false])

        expect(yield* bodies(ann.id, cid)).toEqual(["first words", "second words"])
        expect((yield* rowOf(ann.id, cid)).lastMessage?.body).toBe("second words")
        expect(annSees).toEqual([])
        // My other devices: emptied and deleted, for an app that doesn't know `hidden`.
        expect(upserts(benSees)).toMatchObject([{ id: secret.id, hidden: true, body: "", replyCount: 0 }])
        expect(upserts(benSees)[0]!.deletedAt).not.toBeNull()
        expect(benSees.some((e) => e._tag === "HomeRowUpserted")).toBe(true)
        expect(benSees.some((e) => e._tag === "Read" && e.marker.seq === 1)).toBe(true)
        yield* hides.hide(ben.id, [secret.id]) // again is fine
      }),
  )

  it.effect("a Room whose unread messages I all deleted for myself counts in no badge, at any level", () =>
    Effect.gen(function* () {
      const hides = yield* HideService
      const conversations = yield* ConversationService
      const folders = yield* FolderService
      const { people, group, rooms } = yield* groupWith(["ann", "ben"], ["general", "random"])
      const [ann, ben] = people
      const cid = rooms[0]!.conversationId
      const counts = Effect.gen(function* () {
        const row = yield* conversations.groupRow(ben!.id, group.id)
        const info = yield* (yield* GroupService).get(ben!.id, group.id)
        const room = info.rooms.find((r) => r.room.conversationId === cid)!
        return row?.type === "group"
          ? { unreadRooms: row.unreadRooms, badgeRooms: row.badgeRooms, room: room.unread, level: room.level }
          : null
      })
      const plain = yield* send(ann!.id, cid, "plain")
      expect(yield* counts).toEqual({ unreadRooms: 1, badgeRooms: 1, room: true, level: null })
      yield* hides.hide(ben!.id, [plain.id])
      expect(yield* counts).toEqual({ unreadRooms: 0, badgeRooms: 0, room: false, level: null })
      yield* folders.setLevel(ben!.id, { _tag: "Conversation", id: cid }, "mentions")
      const mention = yield* send(ann!.id, cid, `@${ben!.handle} look`)
      expect(yield* counts).toEqual({ unreadRooms: 1, badgeRooms: 1, room: true, level: "mentions" })
      yield* hides.hide(ben!.id, [mention.id])
      expect(yield* counts).toEqual({ unreadRooms: 0, badgeRooms: 0, room: false, level: "mentions" })
    }),
  )

  it.effect("a Bot's reply I deleted for myself while it was written is no mention of me once it is finished", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { owner, bot, chat: botChat } = yield* botWorld()
      const reply = yield* messages.send({
        conversationId: botChat.id,
        authorId: bot.id,
        body: "",
        clientId: null,
        threadRootId: null,
        alsoSentToRoom: false,
        kind: "bot-reply",
        streaming: true,
      })
      yield* (yield* HideService).hide(owner.id, [reply.id])
      const seen = yield* listen(owner.id)
      yield* messages.setBody(reply.id, `@${owner.handle} done`, false)
      yield* flush
      expect(yield* (yield* InboxService).list(owner.id, null, 10)).toEqual([])
      expect(yield* rowOf(owner.id, botChat.id)).toMatchObject({ unread: false, mentioned: false })
      expect(JSON.stringify(seen)).not.toContain(reply.id)
    }),
  )

  it.effect("a muted Thread stays muted when I delete its first message for myself", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const messages = yield* MessageService
      const { ann, ben, cid } = yield* chat
      const root = yield* send(ann.id, cid, "root")
      yield* send(ben.id, cid, "reply", { threadRootId: root.id })
      const until = (yield* Effect.clockWith((c) => c.currentTimeMillis)) + 3_600_000
      yield* threads.mute(ben.id, root.id, until)
      const benSees = yield* listen(ben.id)
      yield* (yield* HideService).hide(ben.id, [root.id])
      yield* flush
      expect(benSees.filter((e) => e._tag === "ThreadSubscribed")).toMatchObject([
        { rootMessageId: root.id, subscribed: false, mutedUntil: until },
      ])
      expect(yield* messages.thread(ben.id, root.id, null, 10)).toMatchObject({
        root: { hidden: true, body: "" },
        mutedUntil: until,
      })
    }),
  )

  it.effect("later changes to it never bring it back, and a quote of it is empty for me only", () =>
    Effect.gen(function* () {
      const hides = yield* HideService
      const messages = yield* MessageService
      const { ann, ben, cid } = yield* chat
      const secret = yield* send(ann.id, cid, "secret")
      const quoting = yield* send(ann.id, cid, "see above", { replyToId: secret.id })
      yield* hides.hide(ben.id, [secret.id])
      const [annSees, benSees] = [yield* listen(ann.id), yield* listen(ben.id)]
      yield* messages.edit(ann.id, secret.id, "secret two")
      yield* messages.react(ann.id, secret.id, "👍", true)
      yield* flush
      expect(upserts(annSees).filter((m) => m.id === secret.id)).toHaveLength(2)
      expect(upserts(benSees).filter((m) => m.id === secret.id)).toEqual([])
      expect(JSON.stringify(benSees)).not.toContain("secret")
      const quoteFor = (me: PersonId) =>
        messages.list(me, cid, null, 10).pipe(Effect.map((l) => l.find((m) => m.id === quoting.id)!.replyTo))
      expect(yield* quoteFor(ben.id)).toMatchObject({ excerpt: "", deleted: true })
      expect(yield* quoteFor(ann.id)).toMatchObject({ excerpt: "secret two", deleted: false })
    }),
  )

  it.effect(
    "pins: gone from my list with my own pin, still there for others; the notice's excerpt is empty for me",
    () =>
      Effect.gen(function* () {
        const hides = yield* HideService
        const pins = yield* PinService
        const { ann, ben, cid } = yield* chat
        const m = yield* send(ann.id, cid, "pinned secret")
        yield* pins.pin(ann.id, m.id, true, true, false)
        yield* pins.pin(ben.id, m.id, true, false, false)
        yield* hides.hide(ben.id, [m.id])
        expect(yield* pins.pinned(ben.id, cid, null)).toEqual([])
        expect((yield* pins.pinned(ann.id, cid, null)).map((p) => p.message.id)).toEqual([m.id])
        expect((yield* bodies(ben.id, cid)).join()).not.toContain("secret")
        expect((yield* bodies(ann.id, cid)).join()).toContain("pinned secret")
        // Pinned again later: the live notice is empty for me too.
        yield* pins.pin(ann.id, m.id, false, true, false)
        const benSees = yield* listen(ben.id)
        yield* pins.pin(ann.id, m.id, true, true, false)
        yield* flush
        expect(JSON.stringify(benSees)).not.toContain("secret")
      }),
  )

  it.effect("Threads: a hidden reply leaves the count and unread; a hidden root leaves my lists", () =>
    Effect.gen(function* () {
      const hides = yield* HideService
      const messages = yield* MessageService
      const threads = yield* ThreadService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const cid = room!.conversationId
      const root = yield* send(ben!.id, cid, "root")
      yield* send(ann!.id, cid, "one", { threadRootId: root.id })
      yield* threads.markRead(ben!.id, root.id)
      const two = yield* send(ann!.id, cid, "two", { threadRootId: root.id })
      const summary = (me: PersonId) => threads.inConversation(me, cid, false, false, null, 10)
      expect((yield* summary(ben!.id))[0]).toMatchObject({ unread: true, root: { replyCount: 2 } })
      const benSees = yield* listen(ben!.id)
      yield* hides.hide(ben!.id, [two.id])
      yield* flush
      expect(upserts(benSees).find((m) => m.id === root.id)?.replyCount).toBe(1)
      expect((yield* summary(ben!.id))[0]).toMatchObject({ unread: false, root: { replyCount: 1 } })
      expect((yield* messages.thread(ben!.id, root.id, null, 10)).replies.map((m) => m.body)).toEqual(["one"])
      expect((yield* summary(ann!.id))[0]).toMatchObject({ root: { replyCount: 2 } })
      // The next reply counts from what I still have.
      yield* send(ann!.id, cid, "three", { threadRootId: root.id })
      yield* flush
      expect(upserts(benSees).findLast((m) => m.id === root.id)?.replyCount).toBe(2)

      yield* hides.hide(ben!.id, [root.id])
      expect(yield* summary(ben!.id)).toEqual([])
      expect(yield* summary(ann!.id)).toHaveLength(1)
      const opened = yield* messages.thread(ben!.id, root.id, null, 10)
      expect(opened.root).toMatchObject({ hidden: true, body: "" })
      expect(opened.subscribed).toBe(false)
    }),
  )

  it.effect("the Inbox item, the @ marker, the room badge and the notification go with it", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const hides = yield* HideService
      const groups = yield* GroupService
      const conversations = yield* ConversationService
      const inbox = yield* InboxService
      const {
        people: [ann, ben, cy],
        rooms: [room],
        group,
      } = yield* groupWith(["ann", "ben", "cy"])
      const cid = room!.conversationId
      yield* sql`INSERT INTO push_devices (id, person_id, session_id, kind, address, address_hash, created_at)
                 SELECT ${`d_${ben!.id}`}, person_id, id, 'android', 'a', ${ben!.id}, 0 FROM sessions WHERE person_id = ${ben!.id} LIMIT 1`
      const m = yield* send(ann!.id, cid, `hey @${ben!.handle}`)
      expect((yield* standings(sql, m.id, ben!.id)).length).toBe(1)
      expect(yield* conversations.groupRow(ben!.id, group.id)).toMatchObject({ unreadRooms: 1, mentioned: true })
      yield* hides.hide(ben!.id, [m.id])
      expect(yield* standings(sql, m.id, ben!.id)).toEqual([])
      expect((yield* inbox.list(ben!.id, null, 10)).filter((i) => i.messageId === m.id)).toEqual([])
      expect(yield* conversations.groupRow(ben!.id, group.id)).toMatchObject({ unreadRooms: 0, mentioned: false })
      expect((yield* groups.get(ben!.id, group.id)).rooms[0]).toMatchObject({ unread: false, mentioned: false })
      expect(yield* conversations.groupRow(cy!.id, group.id)).toMatchObject({ unreadRooms: 1 })
      // What is still unread stays unread.
      const [a] = [yield* send(ann!.id, cid, "a"), yield* send(ann!.id, cid, "b")]
      yield* hides.hide(ben!.id, [a.id])
      expect(yield* conversations.groupRow(ben!.id, group.id)).toMatchObject({ unreadRooms: 1 })
    }),
  )

  it.effect("only messages of conversations I'm in, all or none; not a channel's posts", () =>
    Effect.gen(function* () {
      const hides = yield* HideService
      const { ann, ben, cid } = yield* chat
      const cy = yield* person("cy")
      const m = yield* send(ann.id, cid, "private")
      expect((yield* Effect.flip(hides.hide(cy.id, [m.id])))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(hides.hide(ben.id, [m.id, "m_none" as never])))._tag).toBe("NotFound")
      expect(yield* bodies(ben.id, cid)).toEqual(["private"])
      const { channel } = yield* (yield* ChannelService).create(ann.id, {
        name: "News" as never,
        handle: null,
        about: null,
        visibility: "private",
      })
      const post = yield* send(ann.id, channel.conversationId, "post")
      expect((yield* Effect.flip(hides.hide(ann.id, [post.id])))._tag).toBe("Invalid")
    }),
  )
})
