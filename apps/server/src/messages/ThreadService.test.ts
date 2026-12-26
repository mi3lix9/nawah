import { it } from "@effect/vitest"
import { type MessageId, MUTE_FOREVER, type Person, type ThreadCursor, type ThreadSummary } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { Conversation } from "../conversations/Conversation.ts"
import { fakeConnector, makeConnector } from "../../test/bots.ts"
import { flush, groupWith, listen, person, send, TestApp } from "../../test/support.ts"
import { BotService } from "../bots/BotService.ts"
import { MessageService } from "./MessageService.ts"
import { ThreadService } from "./ThreadService.ts"

it.layer(TestApp, { timeout: 120_000 })("ThreadService", (it) => {
  it.effect("lists a room's open threads newest reply first, with unread for me; closed only when asked", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const a = yield* send(ann!.id, c, "thread a")
      const b = yield* send(ann!.id, c, "thread b")
      yield* send(ann!.id, c, "no replies: not a thread")
      yield* send(ben!.id, c, "reply a", { threadRootId: a.id })
      yield* send(ben!.id, c, "reply b", { threadRootId: b.id })

      const open = yield* threads.inConversation(ann!.id, c, false, false, null, 10)
      expect(open.map((t) => [t.root.body, t.unread])).toEqual([
        ["thread b", true],
        ["thread a", true],
      ])
      // Ben wrote the newest replies: nothing is unread for him.
      expect((yield* threads.inConversation(ben!.id, c, false, false, null, 10)).every((t) => !t.unread)).toBe(true)

      yield* threads.markRead(ann!.id, b.id)
      expect((yield* threads.inConversation(ann!.id, c, false, false, null, 10)).map((t) => t.unread)).toEqual([
        false,
        true,
      ])

      // Pages: the cursor is the last thread shown.
      const [first] = yield* threads.inConversation(ann!.id, c, false, false, null, 1)
      const next = yield* threads.inConversation(
        ann!.id,
        c,
        false,
        false,
        { lastReplyAt: first!.root.lastReplyAt!, id: first!.root.id },
        10,
      )
      expect(next.map((t) => t.root.body)).toEqual(["thread a"])

      yield* threads.setClosed(ann!.id, a.id, true)
      expect((yield* threads.inConversation(ann!.id, c, false, false, null, 10)).map((t) => t.root.body)).toEqual([
        "thread b",
      ])
      const closed = yield* threads.inConversation(ann!.id, c, true, false, null, 10)
      expect(closed.map((t) => t.root.body)).toEqual(["thread a"])
      expect(closed[0]!.root).toMatchObject({ threadClosedAt: expect.any(Number), threadClosedBy: ann!.id })
    }),
  )

  it.effect("pages walk every thread once, also when several share one last_reply_at", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const roots: Array<string> = []
      for (const n of ["a", "b", "c", "d", "e"]) {
        const r = yield* send(ann!.id, c, `thread ${n}`)
        yield* send(ben!.id, c, `reply ${n}`, { threadRootId: r.id })
        roots.push(r.id)
      }
      // Ties: the first four threads got their last reply in the same millisecond.
      yield* sql`UPDATE messages SET last_reply_at = 1000 WHERE id IN ${sql.in(roots.slice(0, 4))}`
      yield* sql`UPDATE messages SET last_reply_at = 2000 WHERE id = ${roots[4]}`
      const seen: Array<string> = []
      let before: ThreadCursor | null = null
      for (let i = 0; i < 10; i++) {
        const page: ReadonlyArray<ThreadSummary> = yield* threads.inConversation(ann!.id, c, false, false, before, 2)
        const last = page.at(-1)?.root
        if (!last) break
        seen.push(...page.map((t) => t.root.id))
        before = { lastReplyAt: last.lastReplyAt!, id: last.id }
      }
      expect(seen).toHaveLength(5)
      expect(new Set(seen).size).toBe(5)
      expect(seen[0]).toBe(roots[4])
    }),
  )

  it.effect("markRead and delete refuse what isn't a thread root, and a missing message", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const plain = yield* send(ann!.id, c, "no replies")
      const root = yield* send(ann!.id, c, "root")
      const reply = yield* send(ben!.id, c, "reply", { threadRootId: root.id })
      for (const id of [plain.id, reply.id]) {
        expect((yield* Effect.flip(threads.markRead(ann!.id, id)))._tag).toBe("Invalid")
        expect((yield* Effect.flip(threads.delete(ann!.id, id)))._tag).toBe("Invalid")
      }
      const missing = "m_missing" as MessageId
      expect((yield* Effect.flip(threads.markRead(ann!.id, missing)))._tag).toBe("NotFound")
      expect((yield* Effect.flip(threads.delete(ann!.id, missing)))._tag).toBe("NotFound")
    }),
  )

  it.effect(
    "following: the root's author and repliers follow, an @mention follows, Unfollow hides it, posting follows again",
    () =>
      Effect.gen(function* () {
        const threads = yield* ThreadService
        const {
          people: [ann, ben, cy, dee],
          rooms: [room],
        } = yield* groupWith(["ann", "ben", "cyrus", "dee"])
        const c = room!.conversationId
        const mine = (who: typeof ann) =>
          threads.inConversation(who!.id, c, false, true, null, 10).pipe(Effect.map((p) => p.map((t) => t.root.body)))
        const root = yield* send(ann!.id, c, "root")
        const cySeen = yield* listen(cy!.id)
        yield* send(ben!.id, c, `hi @${cy!.handle}`, { threadRootId: root.id })
        yield* flush
        expect(yield* mine(ann)).toEqual(["root"])
        expect(yield* mine(ben)).toEqual(["root"])
        expect(yield* mine(cy)).toEqual(["root"])
        expect(yield* mine(dee)).toEqual([])
        const messages = yield* MessageService
        expect((yield* messages.thread(cy!.id, root.id, null, 10)).subscribed).toBe(true)
        expect((yield* messages.thread(dee!.id, root.id, null, 10)).subscribed).toBe(false)
        expect(cySeen).toContainEqual({
          _tag: "ThreadSubscribed",
          conversationId: c,
          rootMessageId: root.id,
          subscribed: true,
          mutedUntil: null,
        })
        // Dee sees it in the full list, not followed.
        const [all] = yield* threads.inConversation(dee!.id, c, false, false, null, 10)
        expect(all).toMatchObject({ subscribed: false })

        const annSeen = yield* listen(ann!.id)
        yield* threads.subscribe(ann!.id, root.id, false)
        yield* flush
        expect(yield* mine(ann)).toEqual([])
        expect(annSeen).toContainEqual({
          _tag: "ThreadSubscribed",
          conversationId: c,
          rootMessageId: root.id,
          subscribed: false,
          mutedUntil: null,
        })
        // The root's author follows only when the thread starts: a later reply doesn't drag her back in.
        yield* send(ben!.id, c, "more", { threadRootId: root.id })
        expect(yield* mine(ann)).toEqual([])
        yield* send(ann!.id, c, "back", { threadRootId: root.id })
        expect(yield* mine(ann)).toEqual(["root"])
        yield* threads.subscribe(dee!.id, root.id, true)
        expect(yield* mine(dee)).toEqual(["root"])
      }),
  )

  it.effect("deny: an outsider can't follow; a plain message isn't a thread to follow", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const zed = yield* person("zed")
      const c = room!.conversationId
      const root = yield* send(ann!.id, c, "root")
      expect((yield* Effect.flip(threads.subscribe(ann!.id, root.id, true)))._tag).toBe("Invalid")
      yield* send(ben!.id, c, "reply", { threadRootId: root.id })
      expect((yield* Effect.flip(threads.subscribe(zed.id, root.id, true)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(threads.inConversation(zed.id, c, false, true, null, 10)))._tag).toBe("Forbidden")
    }),
  )

  it.effect("deny: an outsider can't list, close, delete or mark read", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const zed = yield* person("zed")
      const c = room!.conversationId
      const root = yield* send(ann!.id, c, "root")
      yield* send(ben!.id, c, "reply", { threadRootId: root.id })
      expect((yield* Effect.flip(threads.inConversation(zed.id, c, false, false, null, 10)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(threads.setClosed(zed.id, root.id, true)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(threads.delete(zed.id, root.id)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(threads.markRead(zed.id, root.id)))._tag).toBe("Forbidden")
    }),
  )

  it.effect(
    "deny: a plain member can't close, reopen or delete someone else's thread; the starter and the owner can",
    () =>
      Effect.gen(function* () {
        const threads = yield* ThreadService
        const {
          people: [own, ben, cy],
          rooms: [room],
        } = yield* groupWith(["own", "ben", "cy"])
        const c = room!.conversationId
        const root = yield* send(ben!.id, c, "ben's thread")
        yield* send(cy!.id, c, "reply", { threadRootId: root.id })

        expect((yield* Effect.flip(threads.setClosed(cy!.id, root.id, true)))._tag).toBe("Forbidden")
        expect((yield* Effect.flip(threads.delete(cy!.id, root.id)))._tag).toBe("Forbidden")
        expect((yield* threads.setClosed(ben!.id, root.id, true)).threadClosedBy).toBe(ben!.id)
        expect((yield* Effect.flip(threads.setClosed(cy!.id, root.id, false)))._tag).toBe("Forbidden")
        expect((yield* threads.setClosed(own!.id, root.id, false)).threadClosedAt).toBeNull()
        // A message with no replies is not a thread.
        const plain = yield* send(ben!.id, c, "plain")
        expect((yield* Effect.flip(threads.setClosed(ben!.id, plain.id, true)))._tag).toBe("Invalid")
      }),
  )

  it.effect("deny: no one closes a Bot chat's thread, not even its starter", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const owner = yield* person("ann")
      const { connectorId } = yield* makeConnector(owner)
      yield* fakeConnector(connectorId)
      const bots = yield* BotService
      const bot = yield* bots.create(owner.id, {
        connectorId,
        t3ProjectId: "proj-1" as never,
        handle: `nc${Math.random().toString(36).slice(2, 8)}`,
        displayName: "Nc",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      })
      const chat = yield* bots.openChat(owner.id, bot.id)
      const root = yield* send(owner.id, chat.id, "root")
      yield* send(owner.id, chat.id, "more", { threadRootId: root.id })
      expect((yield* Effect.flip(threads.setClosed(owner.id, root.id, true)))._tag).toBe("Forbidden")
      const open = yield* threads.inConversation(owner.id, chat.id, false, false, null, 10)
      expect(open.map((t) => [t.root.id, t.root.threadClosedAt])).toEqual([[root.id, null]])
    }),
  )

  it.effect("a person's reply reopens a closed thread", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const root = yield* send(ann!.id, c, "root")
      yield* send(ben!.id, c, "reply", { threadRootId: root.id })
      yield* threads.setClosed(ann!.id, root.id, true)
      const stillClosed = yield* threads.inConversation(ann!.id, c, true, false, null, 10)
      expect(stillClosed.map((t) => t.root.id)).toEqual([root.id])
      yield* send(ben!.id, c, "back again", { threadRootId: root.id })
      const open = yield* threads.inConversation(ann!.id, c, false, false, null, 10)
      expect(open.map((t) => [t.root.id, t.root.threadClosedAt])).toEqual([[root.id, null]])
    }),
  )

  it.effect("delete removes the replies and the thread's name, keeps the root, and tells members", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const root = yield* send(ann!.id, c, "root")
      yield* send(ben!.id, c, "thread only @ann", { threadRootId: root.id })
      yield* send(ben!.id, c, "also in room", { threadRootId: root.id, alsoSentToRoom: true })
      yield* messages.rename(ann!.id, root.id, "Plan")
      const seen = yield* listen(ben!.id)

      const client = yield* Conversation.client
      yield* client(c).DeleteThread({ actor: ann!.id, rootMessageId: root.id as MessageId })
      yield* flush

      expect((yield* threads.inConversation(ben!.id, c, false, false, null, 10)).length).toBe(0)
      expect((yield* threads.inConversation(ben!.id, c, true, false, null, 10)).length).toBe(0)
      const main = yield* messages.list(ben!.id, c, null, 10)
      expect(main.map((m) => m.body)).toEqual(["root"])
      expect(main[0]).toMatchObject({ replyCount: 0, lastReplyAt: null, threadTitle: null, deletedAt: null })
      const [{ n }] = (yield* sql<{ n: number }>`
        SELECT count(*)::int AS n FROM inbox_items WHERE conversation_id = ${c} AND kind IN ('reply', 'mention')`) as [
        { n: number },
      ]
      expect(n).toBe(0)
      expect(seen.some((e) => e._tag === "ThreadDeleted" && e.rootMessageId === root.id)).toBe(true)
      // Gone means gone: it is not a thread any more.
      expect((yield* Effect.flip(threads.delete(ann!.id, root.id)))._tag).toBe("Invalid")
    }),
  )

  it.effect("a thread with a Bot turn in flight can't be deleted", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const root = yield* send(ann!.id, c, "root")
      yield* send(ben!.id, c, "reply", { threadRootId: root.id })
      // A turn row is enough: the check reads bot_turns only (no FK to bots needed for this probe).
      yield* sql`ALTER TABLE bot_turns DISABLE TRIGGER ALL`
      yield* sql`
        INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, state, connector_id, started_at, thread_root_id)
        VALUES ('t_busy', 'b_nobody', ${c}, ${root.id}, 'running', 'k_nobody', 0, ${root.id})`
      yield* sql`ALTER TABLE bot_turns ENABLE TRIGGER ALL`
      expect((yield* Effect.flip(threads.delete(ann!.id, root.id)))._tag).toBe("Invalid")
      yield* sql`DELETE FROM bot_turns WHERE id = 't_busy'`
    }),
  )

  it.effect("closing and reopening a poll's thread returns the poll with the actor's own `mine`", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const poll = yield* send(ann!.id, c, "", {
        content: {
          _tag: "poll",
          poll: {
            question: "Lunch?",
            options: [
              { id: "a", text: "Pizza" },
              { id: "b", text: "Sushi" },
            ],
            multiple: false,
            anonymous: false,
          },
        } as never,
      })
      yield* send(ben!.id, c, "reply", { threadRootId: poll.id })
      yield* messages.vote(ann!.id, poll.id, ["b"] as never)
      const mine = (m: { content?: unknown }) => (m.content as { mine: ReadonlyArray<string> }).mine
      expect(mine(yield* threads.setClosed(ann!.id, poll.id, true))).toEqual(["b"])
      expect(mine(yield* threads.setClosed(ann!.id, poll.id, false))).toEqual(["b"])
    }),
  )

  it.effect("muting a thread is mine alone, shows in its list, and goes with the thread", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const messages = yield* MessageService
      const { people, rooms } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [Person, Person]
      const cat = yield* person("cat")
      const c = rooms[0]!.conversationId
      const root = yield* send(ann.id, c, "Plan")
      expect((yield* Effect.flip(threads.mute(ann.id, root.id, MUTE_FOREVER)))._tag).toBe("Invalid")
      yield* send(ben.id, c, "First", { threadRootId: root.id })
      const seen = yield* listen(ann.id)
      yield* threads.mute(ann.id, root.id, MUTE_FOREVER)
      yield* flush
      expect(seen).toMatchObject([
        { _tag: "ThreadSubscribed", rootMessageId: root.id, subscribed: true, mutedUntil: MUTE_FOREVER },
      ])
      const listed = (who: Person) => threads.inConversation(who.id, c, false, false, null, 10)
      expect((yield* listed(ann))[0]!.mutedUntil).toBe(MUTE_FOREVER)
      expect((yield* listed(ben))[0]!.mutedUntil).toBeNull()
      expect((yield* messages.thread(ann.id, root.id, null, 10)).mutedUntil).toBe(MUTE_FOREVER)
      // Following it again keeps the mute.
      yield* threads.subscribe(ann.id, root.id, false)
      yield* threads.subscribe(ann.id, root.id, true)
      yield* flush
      expect(seen.at(-1)).toMatchObject({ subscribed: true, mutedUntil: MUTE_FOREVER })
      expect((yield* Effect.flip(threads.mute(ann.id, root.id, 0)))._tag).toBe("Invalid")
      expect((yield* Effect.flip(threads.mute(cat.id, root.id, MUTE_FOREVER)))._tag).toBe("Forbidden")
      yield* threads.delete(ann.id, root.id)
      yield* send(ben.id, c, "Anew", { threadRootId: root.id })
      expect((yield* listed(ann))[0]!.mutedUntil).toBeNull()
    }),
  )
})
