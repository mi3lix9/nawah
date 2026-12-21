import { it } from "@effect/vitest"
import { type ConnectionId, type GroupId, type MemberId, type PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, turnStates, until, waitFor } from "../../test/bots.ts"
import { connect, connectionsApp } from "../../test/connections.ts"
import { flush, groupWith, person, send } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ConnectionService } from "./ConnectionService.ts"
import { parseFrom, threadKeysOf } from "./email.ts"
import { OutsideInbox } from "./OutsideInbox.ts"

const app = connectionsApp()

const forumRoom = (owner: PersonId, groupId: GroupId) =>
  Effect.flatMap(Effect.service(GroupService), (groups) =>
    groups.createRoom(owner, groupId, "support", null, null, null, null, "forum"),
  )

/** A Bot (online connector) in a Group room with a Connection. */
const supportWorld = (replyIn: "mention" | "mention-or-reply" = "mention-or-reply") =>
  Effect.gen(function* () {
    const w = yield* botWorld(replyIn)
    const groups = yield* GroupService
    const ben = yield* person("ben")
    const { group, room } = yield* groups.create(w.owner.id, "Shop", "general", [])
    const invite = yield* groups.createInvite(w.owner.id, group.id, 3_600_000, null)
    yield* groups.join(ben.id, invite.code)
    yield* groups.addBot(w.owner.id, group.id, w.bot.id)
    const conn = yield* connect(w.owner.id, group.id, room.id, "webhook")
    return { ...w, ben, group, room, cid: room.conversationId, conn }
  })

const inbound = (
  from: string,
  text: string,
  extra: Partial<Parameters<OutsideInbox["Service"]["receive"]>[1]> = {},
) => ({
  externalId: from,
  address: from,
  name: from.toUpperCase(),
  text,
  threadKey: `thread:${from}`,
  ...extra,
})

it.layer(app.layer, { timeout: 120_000 })("OutsideInbox", (it) => {
  it.effect("a forum room: the first message makes the contact and one Post; later ones reply in it", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const { owner, group } = yield* groupWith(["ann"])
      const room = yield* forumRoom(owner.id, group.id)
      const c = yield* connect(owner.id, group.id, room.id, "webhook")

      const first = yield* inbox.receive(c.id, inbound("omar", "My order is late", { subject: "Order #12" }))
      expect(first.contactId.startsWith("x_")).toBe(true)
      expect(first.message).toMatchObject({
        authorId: first.contactId,
        threadRootId: null,
        threadTitle: "Order #12",
        via: "webhook",
        visibility: "all",
      })
      const second = yield* inbox.receive(c.id, inbound("omar", "Any news?", { externalMessageId: "w-2" }))
      expect(second.contactId).toBe(first.contactId)
      expect(second.rootMessageId).toBe(first.message.id)
      expect(second.message.threadRootId).toBe(first.message.id)
      // The same external id again is the same message, not a new one.
      const again = yield* inbox.receive(c.id, inbound("omar", "Any news?", { externalMessageId: "w-2" }))
      expect(again.message.id).toBe(second.message.id)

      const { root, replies } = yield* messages.thread(owner.id, first.message.id, null, 50)
      expect(root.replyCount).toBe(1)
      expect(replies.map((r) => r.body)).toEqual(["Any news?"])
      const [{ n }] = (yield* sql<{ n: number }>`
        SELECT count(*)::int AS n FROM outside_contacts WHERE connection_id = ${c.id}`) as [{ n: number }]
      expect(n).toBe(1)

      // Someone else gets a Post of their own, titled by their name without a subject.
      const zara = yield* inbox.receive(c.id, inbound("zara", "Hello"))
      expect(zara.contactId).not.toBe(first.contactId)
      expect(zara.message).toMatchObject({ threadRootId: null, threadTitle: "ZARA" })
    }),
  )

  it.effect("a chat room: one Thread root per contact; an off Connection refuses", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const connections = yield* ConnectionService
      const {
        owner,
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(owner.id, group.id, room!.id, "webhook")
      const a = yield* inbox.receive(c.id, inbound("omar", "hi"))
      const b = yield* inbox.receive(c.id, inbound("omar", "still there?"))
      expect(a.message.threadRootId).toBeNull()
      expect(b.message.threadRootId).toBe(a.message.id)
      yield* connections.save(owner.id, group.id, c.id, {
        kind: "webhook",
        name: c.name,
        roomId: room!.id,
        enabled: false,
      })
      expect((yield* inbox.receive(c.id, inbound("omar", "hello?")).pipe(Effect.flip))._tag).toBe("Invalid")
      expect((yield* inbox.receive("cn_nope" as ConnectionId, inbound("omar", "x")).pipe(Effect.flip))._tag).toBe(
        "NotFound",
      )
    }),
  )

  it.effect("email threads by In-Reply-To first, then by sender and subject", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const { owner, group } = yield* groupWith(["ann"])
      const room = yield* forumRoom(owner.id, group.id)
      const c = yield* connect(owner.id, group.id, room.id, "email")
      const receive = (email: Parameters<typeof threadKeysOf>[0]) => {
        const { address, name } = parseFrom(email.from, email.fromName)!
        return inbox.receive(c.id, {
          externalId: address,
          address,
          name,
          subject: email.subject ?? null,
          text: email.text,
          ...threadKeysOf(email, address),
        })
      }
      const first = yield* receive({
        from: "Omar <OMAR@x.test>",
        subject: "Refund",
        text: "I want a refund",
        messageId: "<a1@x.test>",
      })
      expect(first.message.threadTitle).toBe("Refund")
      // "Re:" and case don't start a new Thread.
      const same = yield* receive({ from: "omar@x.test", subject: "RE: refund", text: "please" })
      expect(same.rootMessageId).toBe(first.rootMessageId)
      // A reply to the first email, under a changed subject, still lands there.
      const reply = yield* receive({
        from: "omar@x.test",
        subject: "something else",
        text: "hello?",
        inReplyTo: "<a1@x.test>",
      })
      expect(reply.rootMessageId).toBe(first.rootMessageId)
      // A new subject is a new Post.
      const other = yield* receive({ from: "omar@x.test", subject: "Invoice", text: "send it" })
      expect(other.rootMessageId).not.toBe(first.rootMessageId)
      expect(other.contactId).toBe(first.contactId)
    }),
  )

  it.effect("wakes member Bots set to answer; a Bot owner only it; a person owner nobody", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const connections = yield* ConnectionService
      const { owner, ben, bot, fake, cid, conn } = yield* supportWorld("mention-or-reply")
      const first = yield* inbox.receive(conn.id, inbound("omar", "hi there"))
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      // An outside person's turn runs on the owner's computer, asking before it runs code (outsideCode: always).
      expect(fake.starts()[0]).toMatchObject({ runtimeMode: "approval-required" })
      expect(fake.starts()[0]!.text).toContain("OMAR")
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Completed", turnId, text: "Hello! How can I help?" }))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")

      // A person takes over: the next message wakes no Bot.
      yield* connections.setOwner(ben.id, cid, first.rootMessageId, ben.id as unknown as MemberId)
      yield* inbox.receive(conn.id, inbound("omar", "are you a bot?"))
      yield* flush
      expect(fake.starts().length).toBe(1)
      // Nor does a member's reply there; a mention still does.
      yield* send(ben.id, cid, "I'm on it", { threadRootId: first.rootMessageId })
      yield* flush
      expect(fake.starts().length).toBe(1)
      yield* send(owner.id, cid, `@${bot.handle} draft an answer`, { threadRootId: first.rootMessageId })
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      // The mention came from the owner: no outside gate on that turn.
      expect(fake.starts()[1]!.runtimeMode).toBe("auto")
    }),
  )

  it.effect("a mention-only Bot isn't woken by outside messages", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const { fake, conn } = yield* supportWorld("mention")
      yield* inbox.receive(conn.id, inbound("omar", "hello"))
      yield* flush
      expect(fake.starts().length).toBe(0)
    }),
  )
})

it.layer(app.layer, { timeout: 120_000 })("OutsideInbox thread keys", (it) => {
  it.effect("a key is the contact's own: naming someone else's Thread gets a Thread of one's own", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const { owner, group } = yield* groupWith(["ann"])
      const room = yield* forumRoom(owner.id, group.id)
      const hook = yield* connect(owner.id, group.id, room.id, "webhook")
      // Webhook: Mallory names Omar's `thread`.
      const omar = yield* inbox.receive(hook.id, inbound("omar", "my order", { threadKey: "thread:T-1" }))
      const mallory = yield* inbox.receive(hook.id, inbound("mallory", "me too", { threadKey: "thread:T-1" }))
      expect(mallory.rootMessageId).not.toBe(omar.rootMessageId)
      expect(mallory.message.threadRootId).toBeNull()
      // Omar's next message with that key still lands in his own Thread.
      const again = yield* inbox.receive(hook.id, inbound("omar", "any news?", { threadKey: "thread:T-1" }))
      expect(again.rootMessageId).toBe(omar.rootMessageId)

      // Email: Mallory's In-Reply-To names Omar's Message-ID.
      const mail = yield* connect(owner.id, group.id, room.id, "email")
      const receive = (email: Parameters<typeof threadKeysOf>[0]) => {
        const { address, name } = parseFrom(email.from, email.fromName)!
        return inbox.receive(mail.id, {
          externalId: address,
          address,
          name,
          subject: email.subject ?? null,
          text: email.text,
          ...threadKeysOf(email, address),
        })
      }
      const first = yield* receive({
        from: "omar@x.test",
        subject: "Refund",
        text: "refund?",
        messageId: "<o1@x.test>",
      })
      const sneaky = yield* receive({ from: "mallory@y.test", subject: "Hi", text: "hi", inReplyTo: "<o1@x.test>" })
      expect(sneaky.rootMessageId).not.toBe(first.rootMessageId)
    }),
  )

  it.effect("a key whose Thread was deleted names the new Thread from then on", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const {
        owner,
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(owner.id, group.id, room!.id, "webhook")
      const first = yield* inbox.receive(c.id, inbound("omar", "hello"))
      yield* messages.delete(owner.id, first.rootMessageId)
      const second = yield* inbox.receive(c.id, inbound("omar", "hello again"))
      expect(second.rootMessageId).not.toBe(first.rootMessageId)
      const [row] = yield* sql<{ root: string }>`
        SELECT root_message_id AS root FROM outside_threads WHERE connection_id = ${c.id} AND thread_key = 'thread:omar'`
      expect(row!.root).toBe(second.rootMessageId)
      const third = yield* inbox.receive(c.id, inbound("omar", "still me"))
      expect(third.rootMessageId).toBe(second.rootMessageId)
    }),
  )
})

const limited = connectionsApp(null, { messagesPerMinute: 3, newContactsPerHour: 2 })

it.layer(limited.layer, { timeout: 120_000 })("OutsideInbox limits", (it) => {
  it.effect("a Connection takes so many messages a minute and so many new contacts an hour", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const {
        owner,
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(owner.id, group.id, room!.id, "webhook")
      yield* inbox.receive(c.id, inbound("a", "1"))
      yield* inbox.receive(c.id, inbound("b", "2"))
      // A third new contact in the hour is refused, before any row is made.
      expect((yield* inbox.receive(c.id, inbound("c", "3")).pipe(Effect.flip))._tag).toBe("RateLimited")
      const sql = yield* SqlClient.SqlClient
      const [{ n }] = (yield* sql<{ n: number }>`
        SELECT count(*)::int AS n FROM outside_contacts WHERE connection_id = ${c.id}`) as [{ n: number }]
      expect(n).toBe(2)
      // Three messages in the minute (the refused one counted): a known contact is refused now too.
      expect((yield* inbox.receive(c.id, inbound("a", "4")).pipe(Effect.flip))._tag).toBe("RateLimited")
      // A minute on, known contacts write again; the contact cap still holds for the hour.
      yield* TestClock.adjust("61 seconds")
      yield* inbox.receive(c.id, inbound("a", "5"))
      expect((yield* inbox.receive(c.id, inbound("d", "6")).pipe(Effect.flip))._tag).toBe("RateLimited")
      // Another Connection has limits of its own.
      const other = yield* connect(owner.id, group.id, room!.id, "webhook", { name: "other" })
      yield* inbox.receive(other.id, inbound("z", "hi"))
    }),
  )
})
