import { it } from "@effect/vitest"
import { bitOf, type ConversationId, type MessageId, type PersonId, type PrivateMessage } from "@nawah/contracts"
import { Deferred, Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { fakeConnector, setCapabilities, until, waitFor } from "../../test/bots.ts"
import {
  done,
  hear,
  item,
  mcp,
  outcome,
  someoneWaits,
  summariesAs,
  summaryWorld,
  SUMMARY_READY,
  tool,
  type SummaryWorld,
} from "../../test/summaries.ts"
import { flush, listen, person, send, TestApp } from "../../test/support.ts"
import { Bot } from "../bots/Bot.ts"
import { BotService } from "../bots/BotService.ts"
import { syncBot } from "../connectors/online.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { PrivateMessages } from "./PrivateMessages.ts"
import { readingRound } from "./ReadingScheduler.ts"
import { summaryFolder } from "./shared.ts"
import { SummaryChanges } from "./SummaryChanges.ts"

const listFor = (w: SummaryWorld, rpc = w.catRpc) => rpc["privateMessages.list"]({ conversationId: w.cid })
const topicsOf = (m: PrivateMessage | undefined) => (m?.content._tag === "topics" ? m.content.items : [])
const answerOf = (m: PrivateMessage | undefined) => (m?.content._tag === "answer" ? m.content : null)
const markRead = (me: PersonId, cid: ConversationId, seq: number) =>
  Effect.flatMap(Effect.service(ConversationService), (c) => c.markRead(me, cid, seq))

it.layer(TestApp, { timeout: 240_000 })("Topics", (it) => {
  it.effect("shown with min_messages unread, from items I haven't read, with mine first; no Bot runs for it", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const said = yield* w.talk(12)
      yield* w.reading([
        item([said[0]!.id], { title: "Early" }),
        item([said[5]!.id], { title: "Later" }),
        item([said[6]!.id, said[7]!.id], { title: "For Cat", kind: "needs", people: [w.cat.id as never] }),
        item([said[8]!.id], { title: "Loose end", kind: "promise", people: [w.ben.id as never] }),
      ])
      const starts = w.fake.starts().length
      yield* markRead(w.cat.id, w.cid, said[1]!.seq)
      const [message] = yield* listFor(w)
      expect(message).toMatchObject({ botId: w.bot.id, ownerId: w.ann.id, ownerName: "ann", afterSeq: said[1]!.seq })
      expect(message!.content).toMatchObject({ _tag: "topics", unread: 10 })
      expect(topicsOf(message).map((i) => [i.title, i.mine, i.messageId, i.chatName])).toEqual([
        ["For Cat", true, said[6]!.id, "#general · Team"],
        ["Later", false, said[5]!.id, "#general · Team"],
      ])
      // The same message again, and still there once it is all read.
      yield* markRead(w.cat.id, w.cid, said.at(-1)!.seq)
      expect(yield* listFor(w)).toEqual([message])
      expect(w.fake.starts()).toHaveLength(starts)
    }),
  )

  it.effect("not below min_messages, not for my own messages, not when I turned topics off", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const said = yield* w.talk(10)
      yield* w.reading([item([said[5]!.id])])
      // Half of them are Ben's own.
      expect(yield* listFor(w, w.benRpc)).toEqual([])
      yield* w.catRpc["summaries.setMine"]({ groupId: w.group.id, patch: { topics: false } })
      expect(yield* listFor(w)).toEqual([])
      yield* w.catRpc["summaries.setMine"]({ groupId: w.group.id, patch: { topics: true } })
      expect(yield* listFor(w)).toHaveLength(1)
      yield* w.catRpc["summaries.setMine"]({ groupId: w.group.id, patch: { topics: false } })
      expect(yield* listFor(w)).toEqual([])
    }),
  )

  it.effect("closed is gone for good; only a later reading makes a new one", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const said = yield* w.talk(10)
      yield* w.reading([item([said[0]!.id], { title: "First" })])
      const [message] = yield* listFor(w)
      const heard = yield* hear(w.cat.id)
      expect(yield* outcome(w.benRpc["privateMessages.close"]({ id: message!.id }))).toBe("NotFound")
      yield* TestClock.adjust("1 minute")
      yield* w.catRpc["privateMessages.close"]({ id: message!.id })
      yield* flush
      expect(heard).toContainEqual({ _tag: "PrivateMessageRemoved", id: message!.id, conversationId: w.cid })
      expect(yield* outcome(w.catRpc["privateMessages.close"]({ id: message!.id }))).toBe("NotFound")
      expect(yield* listFor(w)).toEqual([])
      const more = yield* w.talk(10)
      yield* w.reading([item([more[0]!.id], { title: "Second" })])
      const [next] = yield* listFor(w)
      expect(next!.id).not.toBe(message!.id)
      expect(topicsOf(next).map((i) => i.title)).toEqual(["Second"])
    }),
  )

  it.effect("it is in nothing that reads messages: list, search, home, unread, receipts, Inbox, the live stream", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const said = yield* w.talk(10)
      const messages = yield* MessageService
      const conversations = yield* ConversationService
      const inbox = yield* InboxService
      const live = yield* listen(w.cat.id)
      const [benHeard, annHeard] = [yield* hear(w.ben.id), yield* hear(w.ann.id)]
      const snapshot = Effect.all([
        w.stored,
        conversations.home(w.cat.id),
        conversations.get(w.cat.id, w.cid),
        inbox.list(w.cat.id, null, 20),
        inbox.list(w.ann.id, null, 20),
      ])
      const before = yield* snapshot
      yield* w.reading([item([said[0]!.id], { title: "Zebra", text: "Zebra crossing" })], "Zebra line")
      expect(topicsOf((yield* listFor(w))[0])).toHaveLength(1)
      yield* flush
      expect(yield* snapshot).toEqual(before)
      expect(yield* messages.search(w.cat.id, w.cid, "Zebra", 20)).toEqual([])
      expect(live.filter((e) => e._tag !== "BotStatusChanged")).toEqual([])
      expect([...benHeard, ...annHeard].filter((e) => e._tag === "PrivateMessageUpserted")).toEqual([])
      // Nor in what the Bot gets when someone calls it.
      const reply = yield* w.nextStart(w.say(w.ann, `@${w.bot.handle} hi`))
      expect(reply.text).not.toContain("Zebra")
    }),
  )

  it.effect("someone who lost the room gets nothing, wherever they ask, and is told it went", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const said = yield* w.talk(10)
      yield* w.reading([item([said[0]!.id])])
      const [message] = yield* listFor(w)
      yield* w.catRpc["summaries.setMine"]({ groupId: w.group.id, patch: { dailyStory: false } })
      const heard = yield* hear(w.cat.id)
      yield* w.groups.removeMember(w.ann.id, w.group.id, w.cat.id as never)
      expect(yield* outcome(listFor(w))).toBe("Forbidden")
      expect(yield* outcome(w.askAs(w.catRpc, "?"))).toBe("Forbidden")
      expect(yield* w.sql`SELECT 1 FROM private_messages WHERE person_id = ${w.cat.id}`).toEqual([])
      expect(yield* w.sql`SELECT 1 FROM summary_choices WHERE person_id = ${w.cat.id}`).toEqual([])
      yield* (yield* SummaryChanges).drain
      yield* flush
      expect(heard).toContainEqual({ _tag: "PrivateMessageRemoved", id: message!.id, conversationId: w.cid })
      expect(heard.filter((e) => e._tag === "PrivateMessageUpserted")).toEqual([])
    }),
  )

  it.effect("access is checked when it is read, not only when it was made", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const said = yield* w.talk(10)
      yield* w.reading([item([said[0]!.id])])
      const dan = yield* person("dan")
      const danRpc = yield* summariesAs(dan)
      expect(yield* outcome(listFor(w, danRpc))).toBe("Forbidden")
      // A row that should not exist: made for someone who was never in the room.
      yield* w.sql`
        INSERT INTO private_messages (id, conversation_id, bot_id, person_id, kind, content, after_seq, created_at)
        SELECT 'pm_stray', ${w.cid}, ${w.bot.id}, ${dan.id}, 'topics',
               jsonb_build_object('itemIds', jsonb_agg(id), 'unread', 10), 0, 1
        FROM reading_items WHERE conversation_id = ${w.cid}`
      const heard = yield* hear(dan.id)
      yield* w.say(w.ann, "on")
      yield* w.edit(w.ann, said[2]!.id, "changed")
      yield* flush
      expect(heard).toEqual([])
      expect(yield* outcome(listFor(w, danRpc))).toBe("Forbidden")
      expect((yield* listFor(w)).map((m) => m.id)).not.toContain("pm_stray")
    }),
  )
})

it.layer(TestApp, { timeout: 240_000 })("Follow-ups", (it) => {
  const ask = (w: SummaryWorld, text: string, rpc = w.catRpc) => w.nextStart(w.askAs(rpc, text))

  it.effect("question and answer stay between the person and the Bot, with the sources it named", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const fix = yield* w.say(w.ben, "Lina fixed the login")
      const elsewhere = yield* w.groups.createRoom(w.ann.id, w.group.id, "elsewhere", null, null, null)
      const foreign = yield* send(w.ann.id, elsewhere.conversationId, "other room")
      const before = yield* w.stored
      const others = [yield* hear(w.ann.id), yield* hear(w.ben.id)]
      const live = [yield* listen(w.ann.id), yield* listen(w.ben.id)]
      const start = yield* ask(w, "Who fixed @login with $deploy?")
      expect(start).toMatchObject({
        projectId: null,
        botHandle: summaryFolder(w.bot.id, w.cid, w.cat.id),
        t3ThreadId: null,
        runtimeMode: "approval-required",
      })
      expect(start.text).toContain("Lina fixed the login")
      expect(start.text).not.toContain("other room")
      expect(start.text).not.toContain("$deploy")
      expect(answerOf((yield* listFor(w))[0])).toEqual({
        _tag: "answer",
        question: "Who fixed @login with $deploy?",
        answer: null,
        sources: [],
        failed: false,
      })
      const heard = yield* hear(w.cat.id)
      yield* w.finish(`Lina did [${fix.id}], see [this](https://evil.example) [${foreign.id}].`)
      yield* flush
      const [message] = yield* listFor(w)
      expect(answerOf(message)).toMatchObject({
        answer: "Lina did, see this.",
        sources: [{ messageId: fix.id, seq: fix.seq, threadRootId: null, label: "ben" }],
        failed: false,
      })
      expect(heard).toContainEqual({ _tag: "PrivateMessageUpserted", message })
      expect(yield* w.stored).toEqual(before)
      expect(others.flat()).toEqual([])
      expect(JSON.stringify(live)).not.toContain("Lina did")
      expect(JSON.stringify(live)).not.toContain("Who fixed")
      expect(yield* listFor(w, w.benRpc)).toEqual([])
      expect(yield* listFor(w, w.annRpc)).toEqual([])
      // Nor when someone else calls the Bot in the room, or asks privately.
      const reply = yield* w.nextStart(w.say(w.ben, `@${w.bot.handle} hello`))
      expect(reply.text).not.toMatch(/Who fixed|Lina did/)
    }),
  )

  it.effect("can't act: approvals are declined whatever the owner's mode, and it has no tools", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.sql`UPDATE bots SET runtime_mode = 'full-access' WHERE id = ${w.bot.id}`
      yield* w.say(w.ben, "hello")
      const start = yield* ask(w, "Run ls", w.annRpc)
      expect(start.runtimeMode).toBe("approval-required")
      yield* w.fake.emit(w.bot.id, (turnId) => ({
        _tag: "ApprovalRequested",
        turnId,
        requestId: "req-ask" as never,
        tool: "command",
        summary: "ls",
        detail: null,
        text: "ls",
        shell: "posix",
      }))
      yield* until(
        () => w.fake.commands.filter((c) => c._tag === "Stop"),
        (c) => c.length === 1,
      )
      expect(yield* w.sql`SELECT 1 FROM approvals WHERE bot_id = ${w.bot.id}`).toEqual([])
      expect(answerOf((yield* listFor(w, w.annRpc))[0])).toMatchObject({ failed: true, answer: null })
      const next = yield* ask(w, "Then just tell me", w.annRpc)
      expect((yield* mcp(w.token, next.t3, "tools/list")).result.tools).toEqual([])
      for (const name of ["messages_send", "messages_list", "notes_read", "nawah_context"])
        expect((yield* tool(w.token, next.t3, name)).isError).toBe(true)
    }),
  )

  it.effect("a file it read without asking discards the answer, and its T3 thread is never gone on in", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.say(w.ben, "hello")
      const one = yield* ask(w, "Hi?")
      yield* w.finish("Hi.")
      const two = yield* ask(w, "What's in the file?")
      expect(two.t3ThreadId).toBe(one.t3)
      yield* w.fake.emit(w.bot.id, (turnId) => ({ _tag: "Text", turnId, text: "root:x:0" }))
      yield* w.fake.emit(w.bot.id, (turnId) => ({
        _tag: "Step",
        turnId,
        step: { kind: "tool", title: "Read", detail: null },
      }))
      yield* w.fake.emit(w.bot.id, (turnId) => ({ _tag: "Completed", turnId, text: "root:x:0" }))
      const all = yield* listFor(w)
      expect(answerOf(all.at(-1))).toMatchObject({ failed: true, answer: null })
      expect(JSON.stringify(all)).not.toContain("root:x:0")
      expect((yield* ask(w, "And now?")).t3ThreadId).toBeNull()
    }),
  )

  it.effect(
    "a T3 thread that heard a deleted message isn't gone on in, even when the answer that knew it is gone",
    () =>
      Effect.gen(function* () {
        const w = yield* summaryWorld()
        const early = yield* w.say(w.ben, "early news")
        const one = yield* ask(w, "What's new?")
        yield* w.finish(`News [${early.id}]`)
        const secret = yield* w.say(w.ben, "the password is swordfish")
        expect((yield* ask(w, "And now?")).t3ThreadId).toBe(one.t3)
        yield* w.finish(`swordfish [${secret.id}]`)
        // Its answer goes with it; the first answer stays, and names the same T3 thread.
        yield* w.remove(w.ben, secret.id)
        expect(yield* listFor(w)).toHaveLength(1)
        const next = yield* ask(w, "What was the password?")
        expect(next.t3ThreadId).toBeNull()
        expect(next.text).not.toContain("swordfish")
      }),
  )

  it.effect("someone who may no longer use Bots in the room gets no answer to what waits", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.nextStart(w.say(w.ann, `@${w.bot.handle} take your time`))
      yield* w.askAs(w.catRpc, "What?")
      yield* w.sql`
        UPDATE group_roles SET permissions = permissions & ~${bitOf("UseBots").toString()}::bigint
        WHERE group_id = ${w.group.id} AND everyone`
      yield* w.finish("done")
      yield* waitFor(listFor(w), (m) => answerOf(m[0])?.failed === true)
      expect(w.fake.starts()).toHaveLength(1)
      expect(yield* outcome(w.askAs(w.catRpc, "?"))).toBe("Forbidden")
    }),
  )

  it.effect("a question the server lost before the Bot had it fails; one that waits its turn doesn't", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.nextStart(w.say(w.ann, `@${w.bot.handle} take your time`))
      yield* w.askAs(w.benRpc, "Waiting?")
      // Stored, and then the server stopped.
      const lost = yield* (yield* PrivateMessages).ask(w.cat.id, {
        conversationId: w.cid,
        botId: w.bot.id,
        clientId: "lost",
        text: "Lost?",
      })
      const heard = yield* hear(w.cat.id)
      yield* readingRound
      expect(answerOf((yield* listFor(w))[0])).toMatchObject({ failed: false })
      yield* TestClock.adjust("2 minutes")
      yield* readingRound
      yield* flush
      const [message] = yield* listFor(w)
      expect(message).toMatchObject({ id: lost.message.id, content: { failed: true, answer: null } })
      expect(heard).toContainEqual({ _tag: "PrivateMessageUpserted", message })
      expect(answerOf((yield* listFor(w, w.benRpc))[0])).toMatchObject({ failed: false })
    }),
  )

  it.effect("sources say where they are, for a message not loaded yet", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const root = yield* w.say(w.ben, "root")
      const reply = yield* w.say(w.ben, "in the thread", root.id)
      yield* ask(w, "Where?")
      yield* w.finish(`There [${reply.id}]`)
      const place = { messageId: reply.id, seq: reply.seq, threadRootId: root.id }
      expect(answerOf((yield* listFor(w))[0])!.sources).toMatchObject([place])
      yield* w.talk(10)
      yield* w.reading([item([reply.id])])
      const topics = (yield* listFor(w)).flatMap(topicsOf)
      expect(topics).toMatchObject([place])
      yield* w.remove(w.ben, reply.id)
      expect(yield* listFor(w)).toEqual([])
    }),
  )

  it.effect("each person has a T3 thread of their own per room, which goes on with only what is new", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.say(w.ben, "the first news")
      const one = yield* ask(w, "What's new?")
      yield* w.finish("News.")
      const other = yield* ask(w, "What's new?", w.benRpc)
      expect(other.t3ThreadId).toBeNull()
      expect(other.t3).not.toBe(one.t3)
      yield* w.finish("News.")
      yield* w.say(w.ben, "the second news")
      const two = yield* ask(w, "And now?")
      expect(two.t3ThreadId).toBe(one.t3)
      expect(two.text).toContain("the second news")
      expect(two.text).not.toContain("the first news")
      yield* w.finish("More news.")
      const second = yield* w.groups.createRoom(w.ann.id, w.group.id, "second", null, null, null)
      const there = yield* w.nextStart(w.askAs(w.catRpc, "And here?", second.conversationId))
      expect(there.t3ThreadId).toBeNull()
      expect(there.text).not.toMatch(/first news|second news/)
    }),
  )

  it.effect("a message that went is not told again: its answer goes, and the next one starts a new T3 thread", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const secret = yield* w.say(w.ben, "the password is swordfish")
      yield* ask(w, "What's the password?")
      yield* w.finish(`swordfish [${secret.id}]`)
      yield* ask(w, "Anything else?")
      yield* w.finish("No.")
      const heard = yield* hear(w.cat.id)
      yield* w.remove(w.ben, secret.id)
      yield* flush
      expect(JSON.stringify(yield* listFor(w))).not.toContain("swordfish")
      expect(heard.filter((e) => e._tag === "PrivateMessageRemoved").length).toBeGreaterThan(0)
      const next = yield* ask(w, "Again?")
      expect(next.t3ThreadId).toBeNull()
      expect(next.text).not.toContain("swordfish")
      // Deleted while the Bot answers: the answer may repeat it, so there is none.
      const late = yield* w.say(w.ben, "late secret")
      yield* w.finish("fine")
      yield* ask(w, "And the late one?")
      yield* w.remove(w.ben, late.id)
      yield* w.finish("late secret")
      const last = answerOf((yield* listFor(w)).at(-1))
      expect(last).toMatchObject({ failed: true, answer: null })
    }),
  )

  it.effect(
    "refused: follow-ups off, a paused Bot, no right to use it, an empty question, a computer that is off",
    () =>
      Effect.gen(function* () {
        const w = yield* summaryWorld()
        yield* w.say(w.ben, "hello")
        const tryIt = (text = "What?") => outcome(w.askAs(w.catRpc, text))
        const set = (patch: object) =>
          w.annRpc["summaries.setGroupSettings"]({ botId: w.bot.id, groupId: w.group.id, patch })
        yield* set({ followUps: false })
        expect(yield* tryIt()).toBe("Invalid")
        yield* set({ followUps: true })
        yield* w.sql`UPDATE bots SET paused = true WHERE id = ${w.bot.id}`
        expect(yield* tryIt()).toBe("Invalid")
        yield* w.sql`UPDATE bots SET paused = false, use_access = 'owner' WHERE id = ${w.bot.id}`
        expect(yield* tryIt()).toBe("Forbidden")
        yield* w.sql`UPDATE bots SET use_access = 'members' WHERE id = ${w.bot.id}`
        expect(yield* tryIt("   ")).toBe("Invalid")
        yield* w.fake.drop
        expect(yield* tryIt()).toBe("Invalid")
        // Nothing stays of a question the Bot didn't take.
        expect(yield* w.sql`SELECT 1 FROM private_messages WHERE conversation_id = ${w.cid}`).toEqual([])
        expect(w.fake.starts()).toEqual([])
      }),
  )

  it.effect("a question goes only to the Bot it was written to, also when another took over while it waited", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const other = yield* (yield* BotService).create(w.ann.id, {
        connectorId: w.connectorId,
        t3ProjectId: "proj-1" as never,
        handle: `third${Math.random().toString(36).slice(2, 7)}`,
        displayName: "Third",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      })
      yield* syncBot(w.connectorId)
      yield* w.groups.addBot(w.ann.id, w.group.id, other.id)
      const question = { conversationId: w.cid, botId: other.id, clientId: "to-other", text: "What?" }
      expect(yield* outcome(w.catRpc["privateMessages.ask"](question))).toBe("Invalid")

      yield* w.nextStart(w.say(w.ann, `@${w.bot.handle} take your time`))
      yield* w.askAs(w.catRpc, "Only for Pony")
      const set = (botId: typeof other.id, enabled: boolean) =>
        w.annRpc["summaries.setGroupSettings"]({ botId, groupId: w.group.id, patch: { enabled } })
      yield* set(w.bot.id, false)
      yield* set(other.id, true)
      yield* w.finish("done")
      expect(yield* outcome(w.askAs(w.catRpc, "For Pony again"))).toBe("Invalid")
      expect(w.fake.starts()).toHaveLength(1)
      expect(yield* listFor(w)).toEqual([])
    }),
  )

  it.effect("the same clientId again is the same question, even twice at once; another person's is their own", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.say(w.ben, "hello")
      const question = { conversationId: w.cid, botId: w.bot.id, clientId: "one", text: "What?" }
      const askOnce = w.catRpc["privateMessages.ask"](question)
      yield* w.nextStart(
        Effect.map(Effect.all([askOnce, askOnce], { concurrency: 2 }), ([a, b]) => expect(a.id).toBe(b.id)),
      )
      yield* w.finish("That.")
      const again = yield* askOnce
      expect(answerOf(again)).toMatchObject({ answer: "That." })
      expect(w.fake.starts()).toHaveLength(1)
      expect(yield* listFor(w)).toHaveLength(1)
      const bens = yield* w.benRpc["privateMessages.ask"](question)
      expect(bens.id).not.toBe(again.id)
      // Closed is gone for good: a late retry doesn't ask it anew.
      yield* w.catRpc["privateMessages.close"]({ id: again.id })
      expect(yield* outcome(askOnce)).toBe("Conflict")
    }),
  )

  it.effect("when the same question is being stored on another connection, that one is the answer", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const { sql } = w
      const held = yield* Deferred.make<void>()
      const other = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`
              INSERT INTO private_messages (id, conversation_id, bot_id, person_id, kind, content, after_seq, client_id,
                                            created_at)
              VALUES ('pm_first', ${w.cid}, ${w.bot.id}, ${w.cat.id}, 'answer',
                      '{"question":"What?","answer":null,"failed":false}'::jsonb, 0, 'race', ${Date.now()})`
            yield* Deferred.succeed(held, undefined)
            yield* someoneWaits
          }),
        )
        .pipe(Effect.forkScoped)
      yield* Deferred.await(held)
      const question = { conversationId: w.cid, botId: w.bot.id, clientId: "race", text: "What?" }
      expect((yield* w.catRpc["privateMessages.ask"](question)).id).toBe("pm_first")
      expect((yield* Fiber.await(other))._tag).toBe("Success")
      expect(yield* listFor(w)).toHaveLength(1)
      expect(w.fake.starts()).toEqual([])
    }),
  )

  it.effect("what was answered before is told again to a new T3 thread only while its messages are there", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const secret = yield* w.say(w.ben, "the password is swordfish")
      yield* ask(w, "What's the password?")
      yield* w.finish(`swordfish [${secret.id}]`)
      // The Bot moved: its T3 threads can't be gone on in, so the next one is told what was said.
      yield* w.sql`UPDATE bot_turns SET moved_away = true WHERE bot_id = ${w.bot.id}`
      // So far on that the password isn't among the newest messages any more.
      yield* w.sql`
        INSERT INTO messages (id, conversation_id, seq, author_id, body, created_at)
        SELECT 'm_many' || ${w.cid} || n, ${w.cid}, last_seq + n, ${w.ben.id}, 'more', 1
        FROM conversations, generate_series(1, 320) n WHERE id = ${w.cid}`
      yield* w.sql`UPDATE conversations SET last_seq = last_seq + 320, last_main_seq = last_seq + 320 WHERE id = ${w.cid}`
      const second = yield* ask(w, "Anything else?")
      expect(second.t3ThreadId).toBeNull()
      expect(second.text).not.toContain("the password is")
      expect(second.text).toContain("swordfish")
      // Deleted while the second is worked on: its answer may repeat it, so there is none, nor is its thread gone on in.
      yield* w.remove(w.ben, secret.id)
      yield* w.finish("As I said, swordfish")
      const left = yield* listFor(w)
      expect(JSON.stringify(left)).not.toContain("swordfish")
      expect(answerOf(left.at(-1))).toMatchObject({ failed: true })
      const third = yield* ask(w, "And now?")
      expect(third.t3ThreadId).toBeNull()
      expect(third.text).not.toContain("swordfish")
    }),
  )

  it.effect("a question that waits while the Bot is paused fails without a word in the room", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.talk(10)
      yield* w.read
      yield* w.askAs(w.catRpc, "What about my salary?")
      const before = yield* w.stored
      yield* w.sql`UPDATE bots SET paused = true WHERE id = ${w.bot.id}`
      yield* w.publish()
      yield* waitFor(listFor(w), (list) => answerOf(list.at(-1))?.failed === true)
      expect(yield* w.stored).toEqual(before)
      expect(w.fake.starts()).toHaveLength(1)
    }),
  )

  it.effect("the computer goes away before T3 confirmed it: the question fails and is never sent again", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.say(w.ben, "hello")
      w.fake.config.answerStart = false
      yield* w.askAs(w.catRpc, "What?")
      const [first] = yield* until(
        () => w.fake.starts(),
        (s) => s.length === 1,
      )
      yield* w.fake.drop
      expect(answerOf((yield* listFor(w))[0])).toMatchObject({ failed: true, answer: null })
      const back = yield* fakeConnector(w.connectorId)
      yield* setCapabilities(w.connectorId, SUMMARY_READY)
      yield* (yield* Bot.client)(w.bot.id).TurnEvent({ event: done("Late answer")(first!.turnId) })
      expect(back.starts()).toEqual([])
      expect(JSON.stringify(yield* listFor(w))).not.toContain("Late answer")
      yield* w.askAs(w.catRpc, "What?")
      yield* until(
        () => back.starts(),
        (s) => s.length === 1,
      )
      expect(back.starts()[0]!.turnId).not.toBe(first!.turnId)
    }),
  )

  it.effect("on a connector that doesn't tell of every tool, it says who has to update what", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* setCapabilities(w.connectorId, ["bot-recipes", "skills", "mode-limit"])
      expect(yield* Effect.flip(w.askAs(w.catRpc, "What?"))).toMatchObject({
        _tag: "Invalid",
        message: expect.stringContaining("update nawah-connector"),
      })
      expect(yield* listFor(w)).toEqual([])
      expect(w.fake.starts()).toEqual([])
    }),
  )

  it.effect("closing a question that waits cancels its turn, running or queued", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.say(w.ben, "hello")
      yield* ask(w, "Running?")
      yield* w.askAs(w.catRpc, "Queued?")
      const [running, queued] = yield* listFor(w)
      const states = w.sql<{ state: string }>`
        SELECT state FROM bot_turns WHERE bot_id = ${w.bot.id} AND summary_kind = 'ask' ORDER BY id`.pipe(
        Effect.map((r) => r.map((t) => t.state)),
      )
      yield* w.catRpc["privateMessages.close"]({ id: queued!.id })
      expect((yield* states)[1]).toBe("stopped")
      expect(w.fake.commands.filter((c) => c._tag === "Stop")).toEqual([])
      yield* w.catRpc["privateMessages.close"]({ id: running!.id })
      expect(yield* states).toEqual(["stopped", "stopped"])
      yield* until(
        () => w.fake.commands.filter((c) => c._tag === "Stop"),
        (c) => c.length === 1,
      )
      expect(w.fake.starts()).toHaveLength(1)
      expect(yield* listFor(w)).toEqual([])
    }),
  )

  it.effect("counts toward the asker's hourly limit", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.sql`UPDATE bots SET level_caps = jsonb_set(level_caps, '{user,turnsPerHour}', '1') WHERE id = ${w.bot.id}`
      yield* w.say(w.ben, "hello")
      yield* ask(w, "One?")
      yield* w.finish("Yes.")
      expect(yield* outcome(w.askAs(w.catRpc, "Two?"))).toBe("RateLimited")
      expect(yield* listFor(w)).toHaveLength(1)
    }),
  )

  it.effect("the person loses the room while the Bot works: the answer goes nowhere", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.say(w.ben, "hello")
      yield* ask(w, "What?")
      const heard = yield* hear(w.cat.id)
      yield* w.groups.removeMember(w.ann.id, w.group.id, w.cat.id as never)
      yield* w.finish("A private answer")
      yield* flush
      expect(JSON.stringify(heard)).not.toContain("A private answer")
      expect(yield* w.sql`SELECT 1 FROM private_messages WHERE content::text LIKE '%A private answer%'`).toEqual([])
    }),
  )

  it.effect("a failed turn says so", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.say(w.ben, "hello")
      yield* ask(w, "What?")
      yield* w.fake.emit(w.bot.id, (turnId) => ({ _tag: "Failed", turnId, reason: "out of tokens" }))
      const [message] = yield* waitFor(listFor(w), (m) => answerOf(m[0])?.failed === true)
      expect(answerOf(message)).toMatchObject({ answer: null, failed: true })
      expect(JSON.stringify(message)).not.toContain("out of tokens")
    }),
  )

  it.effect("a made-up message id never becomes a source", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.say(w.ben, "hello")
      yield* ask(w, "What?")
      const madeUp = "m_00000000-0000-7000-8000-000000000000" as MessageId
      yield* w.finish(`Something [${madeUp}].`)
      expect(answerOf((yield* listFor(w))[0])).toMatchObject({ answer: "Something.", sources: [] })
    }),
  )
})
