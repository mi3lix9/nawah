import { it } from "@effect/vitest"
import { DEFAULT_GATES, type ApprovalId, type ConversationId, type MessageId, type PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, turnStates, until, waitFor } from "../../test/bots.ts"
import { connect, connectionsApp } from "../../test/connections.ts"
import { groupWith, person, send } from "../../test/support.ts"
import { Bot } from "../bots/Bot.ts"
import { Conversation } from "../conversations/Conversation.ts"
import { GroupService } from "../groups/GroupService.ts"
import { threadKeysOf } from "./email.ts"
import { ConnectionService } from "./ConnectionService.ts"
import { OutsideInbox } from "./OutsideInbox.ts"

/** Where a message stands: its `via` and visibility. */
const stateOf = (id: string) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{ via: string | null; visibility: string }>`SELECT via, visibility FROM messages WHERE id = ${id}`.pipe(
      Effect.map((r) => r[0]!),
    ),
  )

const sendAs = (
  author: PersonId,
  conversationId: ConversationId,
  body: string,
  threadRootId: MessageId | null,
  visibility?: "all" | "internal",
) =>
  Effect.flatMap(Conversation.client, (client) =>
    client(conversationId).Send({
      conversationId,
      authorId: author,
      body,
      clientId: null,
      threadRootId,
      alsoSentToRoom: false,
      ...(visibility ? { visibility } : {}),
    }),
  )

const telegramIn = (chatId: number, text: string) => ({
  externalId: String(chatId),
  address: `@user${chatId}`,
  name: `User ${chatId}`,
  text,
  threadKey: `chat:${chatId}`,
})

const app = connectionsApp()

it.layer(app.layer, { timeout: 120_000 })("OutsideOutbox", (it) => {
  it.effect("a member's reply goes out only to that Thread's contact; internal notes and other Threads never do", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const {
        people: [ann, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const cid = room!.conversationId
      const c = yield* connect(ann!.id, group.id, room!.id, "telegram", { secret: "77:tok" })
      const omar = yield* inbox.receive(c.id, telegramIn(100, "hi"))
      yield* inbox.receive(c.id, telegramIn(200, "hello"))
      // Only what went out (the Telegram poller's own getUpdates calls don't count).
      const sends = () => app.outside.calls.filter((r) => r.url.endsWith("/bot77:tok/sendMessage"))

      const reply = yield* sendAs(ben!.id, cid, "Hi Omar, checking", omar.rootMessageId)
      yield* waitFor(stateOf(reply.id), (s) => s.via === "telegram")
      const sent = sends()
      expect(sent).toHaveLength(1)
      expect(sent[0]!.url).toMatch(/\/bot77:tok\/sendMessage$/)
      expect(sent[0]!.json).toEqual({ chat_id: "100", text: "Hi Omar, checking" })

      // An internal note stays in Nawah, marked as such.
      const note = yield* sendAs(ben!.id, cid, "He ordered twice", omar.rootMessageId, "internal")
      expect(note.visibility).toBe("internal")
      // A Thread of members, in the same room: nothing leaves.
      const own = yield* send(ann!.id, cid, "team chat")
      const ownReply = yield* sendAs(ben!.id, cid, "sure", own.id)
      const last = yield* sendAs(ben!.id, cid, "One more thing", omar.rootMessageId)
      yield* waitFor(stateOf(last.id), (s) => s.via === "telegram")
      expect(sends().map((r) => (r.json as { text: string }).text)).toEqual(["Hi Omar, checking", "One more thing"])
      expect(yield* stateOf(note.id)).toEqual({ via: null, visibility: "internal" })
      expect((yield* stateOf(ownReply.id)).via).toBeNull()
    }),
  )

  it.effect("an internal note is refused in a room with no Connection", () =>
    Effect.gen(function* () {
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      const refused = yield* sendAs(ann!.id, room!.conversationId, "psst", null, "internal").pipe(Effect.flip)
      expect(refused).toMatchObject({ _tag: "Invalid" })
    }),
  )

  it.effect("a failed delivery stays unsent and shows as the Connection's lastError", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const connections = yield* ConnectionService
      const {
        people: [ann],
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(ann!.id, group.id, room!.id, "telegram", { secret: "78:tok" })
      const omar = yield* inbox.receive(c.id, telegramIn(300, "hi"))
      app.outside.fail = "the service can't be reached"
      const reply = yield* sendAs(ann!.id, room!.conversationId, "hello", omar.rootMessageId)
      const listed = yield* waitFor(connections.list(ann!.id, group.id), (l) => l[0]!.lastError !== null)
      app.outside.fail = null
      expect(listed[0]!.lastError).toContain("can't be reached")
      expect((yield* stateOf(reply.id)).via).toBeNull()
    }),
  )

  it.effect("email without RESEND_API_KEY: stored in the outbox with its threading headers, nothing sent", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(ann!.id, group.id, room!.id, "email", { name: "Acme Support" })
      const omar = yield* inbox.receive(c.id, {
        externalId: "omar@x.test",
        address: "omar@x.test",
        name: "Omar",
        subject: "Refund",
        text: "please",
        threadKey: "subject:omar@x.test:refund",
        aliasKeys: ["mid:a1@x.test"],
      })
      const reply = yield* sendAs(ann!.id, room!.conversationId, "Refunded!", omar.rootMessageId)
      yield* waitFor(stateOf(reply.id), (s) => s.via === "email")
      expect(app.outside.calls.some((r) => r.url.includes("resend"))).toBe(false)
      const [row] = yield* sql<{
        toAddress: string
        fromAddress: string
        subject: string
        body: string
        inReplyTo: string | null
        refs: string | null
        providerId: string | null
      }>`SELECT to_address, from_address, subject, body, in_reply_to, refs, provider_id FROM email_outbox WHERE message_id = ${reply.id}`
      expect(row).toEqual({
        toAddress: "omar@x.test",
        fromAddress: "Acme Support <support@acme.test>",
        subject: "Re: Refund",
        body: "Refunded!",
        inReplyTo: "a1@x.test",
        refs: "a1@x.test",
        providerId: null,
      })
    }),
  )

  it.effect("an email's subject is the outside person's own, whatever the Thread is called since", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(ann!.id, group.id, room!.id, "email", { name: "Acme Support" })
      let n = 0
      /** The subject of the reply to an email with `subject`, once its Thread is called `title`. */
      const replied = (subject: string, title: string | null, by: string) =>
        Effect.gen(function* () {
          const address = `omar${n++}@x.test`
          const email = { from: address, subject, text: "please" }
          const { rootMessageId } = yield* inbox.receive(c.id, {
            externalId: address,
            address,
            name: "Omar",
            subject,
            text: "please",
            ...threadKeysOf(email, address),
          })
          if (title !== null)
            yield* sql`UPDATE messages SET thread_title = ${title}, thread_title_by = ${by} WHERE id = ${rootMessageId}`
          const reply = yield* sendAs(ann!.id, room!.conversationId, "Done", rootMessageId)
          yield* waitFor(stateOf(reply.id), (s) => s.via === "email")
          const [row] = yield* sql<{ subject: string }>`SELECT subject FROM email_outbox WHERE message_id = ${reply.id}`
          return row!.subject
        })
      expect(yield* replied("Order 12", null, "")).toBe("Re: Order 12")
      expect(yield* replied("RE: Order 12", null, "")).toBe("RE: Order 12")
      const long = `Order ${"x".repeat(200)}`
      expect(long).toContain((yield* replied(long, null, "")).slice(4))
      expect(yield* replied("Order 12", "Known fraudster", "member")).toBe("Re: order 12")
      expect(yield* replied("", "Known fraudster check", "t3")).toBe("Re: Acme Support")
      expect(yield* replied("", "Known fraudster", "member")).toBe("Re: Acme Support")
    }),
  )

  it.effect("sendOutside always: the Bot's reply waits for its owner; allowed goes out, denied stays internal", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const { owner, bot, fake } = yield* botWorld("mention-or-reply")
      app.gates.set(bot.id, { ...DEFAULT_GATES, sendOutside: "always" })
      const ben = yield* person("ben")
      const { group, room } = yield* groups.create(owner.id, "Shop", "general", [])
      yield* groups.addBot(owner.id, group.id, bot.id)
      const c = yield* connect(owner.id, group.id, room.id, "web-chat")

      const answer = (n: number, text: string) =>
        Effect.gen(function* () {
          yield* until(
            () => fake.starts().length,
            (k) => k === n,
          )
          yield* fake.emit(bot.id, (turnId) => ({ _tag: "Completed", turnId, text }))
          yield* waitFor(turnStates(bot.id), (s) => s.length === n && s.every((x) => x === "completed"))
        })
      const held = (rootId: string) =>
        waitFor(
          sql<{ id: string; messageId: string; state: string }>`
            SELECT a.id, a.t3_request_id AS message_id, a.state FROM approvals a JOIN messages m ON m.id = a.t3_request_id
            WHERE a.tool = 'send-outside' AND m.thread_root_id = ${rootId}`,
          (r) => r.length === 1,
        ).pipe(Effect.map((r) => r[0]!))

      const first = yield* inbox.receive(c.id, telegramIn(1, "Can I get a discount?"))
      yield* answer(1, "Yes, 50% off!")
      const a1 = yield* held(first.rootMessageId)
      // The first Bot to answer owns the Thread; its reply hasn't left.
      const [root] = yield* sql<{
        owner: string
      }>`SELECT thread_owner AS owner FROM messages WHERE id = ${first.rootMessageId}`
      expect(root!.owner).toBe(bot.id)
      expect(yield* stateOf(a1.messageId)).toEqual({ via: null, visibility: "all" })
      // Someone else can't answer for the owner.
      const stranger = yield* (yield* Bot.client)(bot.id)
        .Decide({ approvalId: a1.id as ApprovalId, decision: "allow-once", actor: ben.id })
        .pipe(Effect.flip)
      expect(stranger._tag).toBe("Forbidden")
      const decided = yield* (yield* Bot.client)(bot.id).Decide({
        approvalId: a1.id as ApprovalId,
        decision: "deny",
        actor: owner.id,
      })
      expect(decided.state).toBe("denied")
      expect(yield* stateOf(a1.messageId)).toEqual({ via: null, visibility: "internal" })

      const second = yield* inbox.receive(c.id, telegramIn(2, "Where is my parcel?"))
      yield* answer(2, "On its way")
      const a2 = yield* held(second.rootMessageId)
      const allowed = yield* (yield* Bot.client)(bot.id).Decide({
        approvalId: a2.id as ApprovalId,
        decision: "allow-once",
        actor: owner.id,
      })
      expect(allowed.state).toBe("allowed")
      expect(yield* stateOf(a2.messageId)).toEqual({ via: "web-chat", visibility: "all" })
      // Answered twice is a Conflict.
      const twice = yield* (yield* Bot.client)(bot.id)
        .Decide({ approvalId: a2.id as ApprovalId, decision: "allow-once", actor: owner.id })
        .pipe(Effect.flip)
      expect(twice._tag).toBe("Conflict")
    }),
  )

  it.effect("sendOutside unsure (the default): the Bot's reply goes out at once", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const { owner, bot, fake } = yield* botWorld("mention-or-reply")
      const { group, room } = yield* groups.create(owner.id, "Shop", "general", [])
      yield* groups.addBot(owner.id, group.id, bot.id)
      const c = yield* connect(owner.id, group.id, room.id, "web-chat")
      const first = yield* inbox.receive(c.id, telegramIn(9, "hello"))
      yield* until(
        () => fake.starts().length,
        (k) => k === 1,
      )
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Completed", turnId, text: "Hi!" }))
      const [reply] = yield* waitFor(
        sql<{ via: string | null }>`
          SELECT via FROM messages WHERE thread_root_id = ${first.rootMessageId} AND kind = 'bot-reply'`,
        (r) => r[0]?.via === "web-chat",
      )
      expect(reply!.via).toBe("web-chat")
    }),
  )
})

const withResend = connectionsApp("re_test_key")

it.layer(withResend.layer, { timeout: 120_000 })("OutsideOutbox with Resend", (it) => {
  it.effect("sends through Resend with In-Reply-To and References, and records the provider id", () =>
    Effect.gen(function* () {
      const inbox = yield* OutsideInbox
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(ann!.id, group.id, room!.id, "email", { name: "Acme" })
      const omar = yield* inbox.receive(c.id, {
        externalId: "omar@x.test",
        address: "omar@x.test",
        name: "Omar",
        subject: "Re: Invoice",
        text: "where is it",
        threadKey: "subject:omar@x.test:invoice",
        aliasKeys: ["mid:b1@x.test"],
      })
      const reply = yield* sendAs(ann!.id, room!.conversationId, "Attached", omar.rootMessageId)
      yield* waitFor(stateOf(reply.id), (s) => s.via === "email")
      const call = withResend.outside.calls.find((r) => r.url === "https://api.resend.com/emails")!
      expect(call.headers).toEqual({ authorization: "Bearer re_test_key" })
      const body = call.json as { from: string; to: Array<string>; subject: string; headers: Record<string, string> }
      expect(body).toMatchObject({ from: "Acme <support@acme.test>", to: ["omar@x.test"], subject: "Re: Invoice" })
      expect(body.headers).toMatchObject({ "In-Reply-To": "<b1@x.test>", References: "<b1@x.test>" })
      expect(body.headers["Message-ID"]).toMatch(new RegExp(`^<${reply.id}@`))
      const [row] = yield* sql<{
        providerId: string
      }>`SELECT provider_id FROM email_outbox WHERE message_id = ${reply.id}`
      expect(row!.providerId).toMatch(/^re_/)

      // The customer answers our email: same Thread, found by its Message-ID.
      const answer = yield* inbox.receive(c.id, {
        externalId: "omar@x.test",
        address: "omar@x.test",
        name: "Omar",
        subject: "totally new subject",
        text: "thanks",
        threadKey: "subject:omar@x.test:totally new subject",
        replyToKeys: [`mid:${body.headers["Message-ID"]!.slice(1, -1)}`],
      })
      expect(answer.rootMessageId).toBe(omar.rootMessageId)
    }),
  )
})
