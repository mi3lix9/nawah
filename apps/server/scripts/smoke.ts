/**
 * End-to-end smoke test against a running server (`bun run start`, then `bun scripts/smoke.ts`).
 * Real HTTP auth and real `RpcClient`s over WebSocket. Prints PASS or FAIL per step.
 */
import type { LiveEvent, MessageId } from "@nawah/contracts"
import { Effect, Fiber, Stream } from "effect"
import { connect, connectWithTicket, signUp, wsTicket, type Client } from "./client.ts"
import { botSteps } from "./smokeBot.ts"

const baseUrl = process.env["NAWAH_URL"] ?? `http://localhost:${process.env["PORT"] ?? 4410}`
const run = Math.random().toString(36).slice(2, 8)
let failed = 0

const step = <A, R>(name: string, effect: Effect.Effect<A, unknown, R>) =>
  effect.pipe(
    Effect.tap(() => Effect.sync(() => console.log(`PASS ${name}`))),
    Effect.tapCause((cause) =>
      Effect.sync(() => {
        failed++
        console.log(`FAIL ${name}: ${String(cause)}`)
      }),
    ),
    Effect.option,
  )

const check = (ok: boolean, what: string) => (ok ? Effect.void : Effect.fail(what))

const program = Effect.gen(function* () {
  const alice = yield* signUp(baseUrl, {
    email: `alice-${run}@example.com`,
    password: "correct horse",
    handle: `alice_${run}`,
    displayName: "Alice",
  })
  const bob = yield* signUp(baseUrl, {
    email: `bob-${run}@example.com`,
    password: "correct horse",
    handle: `bob_${run}`,
    displayName: "Bob",
  })
  console.log(`PASS sign up two people (alice_${run}, bob_${run})`)

  const a: Client = yield* connect(baseUrl, alice.token)
  const b: Client = yield* connect(baseUrl, bob.token)

  // Bob listens to his live events from the start.
  const bobEvents: Array<LiveEvent> = []
  const listener = yield* b["events.subscribe"]().pipe(
    Stream.runForEach((e) => Effect.sync(() => bobEvents.push(e))),
    Effect.forkScoped,
  )
  yield* Effect.sleep("300 millis")
  const nextEvent = (tag: LiveEvent["_tag"], from = 0) =>
    Effect.gen(function* () {
      for (let i = 0; i < 40; i++) {
        const hit = bobEvents.slice(from).find((e) => e._tag === tag)
        if (hit) return hit
        yield* Effect.sleep("100 millis")
      }
      return yield* Effect.fail(`no ${tag} event`)
    })

  const created = yield* step(
    "create a Group with two rooms",
    Effect.gen(function* () {
      const { group, room } = yield* a["groups.create"]({ name: "Team", firstRoomName: "general", memberIds: [] })
      const room2 = yield* a["groups.createRoom"]({
        groupId: group.id,
        name: "random",
        sectionId: null,
        topic: null,
        icon: null,
      })
      const g = yield* a["groups.get"]({ groupId: group.id })
      yield* check(g.rooms.length === 2, "expected 2 rooms")
      return { group, room, room2 }
    }),
  )
  if (created._tag === "None") return
  const { group, room, room2 } = created.value

  const joined = yield* step(
    "invite and join",
    Effect.gen(function* () {
      const invite = yield* a["groups.createInvite"]({ groupId: group.id, expiresInMs: 3_600_000, maxUses: 5 })
      const preview = yield* b["groups.previewInvite"]({ code: invite.code })
      yield* check(preview.group.id === group.id, "preview shows the Group")
      yield* b["groups.join"]({ code: invite.code })
      const g = yield* b["groups.get"]({ groupId: group.id })
      yield* check(g.members.length === 2, "two members")
    }),
  )
  if (joined._tag === "None") return

  yield* step(
    "send a message, the second person gets it live",
    Effect.gen(function* () {
      const from = bobEvents.length
      yield* a["messages.send"]({
        conversationId: room.conversationId,
        body: "hello team",
        clientId: `hello-${run}`,
        threadRootId: null,
        alsoSentToRoom: false,
      })
      const ev = yield* nextEvent("MessageUpserted", from)
      yield* check(ev._tag === "MessageUpserted" && ev.message.body === "hello team", "live message")
      const list = yield* b["messages.list"]({ conversationId: room.conversationId, beforeSeq: null, limit: 50 })
      yield* check(list.length === 1 && list[0]!.seq === 1, "bob lists it with seq 1")
    }),
  )

  yield* step(
    "unread: the Group shows 1 unread room, then 0 after read",
    Effect.gen(function* () {
      const rows = yield* b["home.list"]({})
      const row = rows.find((r) => r.type === "group")
      yield* check(
        row?.type === "group" && row.unreadRooms === 1,
        `unreadRooms=${row?.type === "group" ? row.unreadRooms : "?"}`,
      )
      yield* b["conversations.markRead"]({ conversationId: room.conversationId, seq: 1 })
      const after = (yield* b["home.list"]({})).find((r) => r.type === "group")
      yield* check(after?.type === "group" && after.unreadRooms === 0, "unreadRooms back to 0")
    }),
  )

  yield* step(
    "thread reply with Also send to room",
    Effect.gen(function* () {
      const [root] = yield* b["messages.list"]({ conversationId: room.conversationId, beforeSeq: null, limit: 50 })
      const reply = yield* b["messages.send"]({
        conversationId: room.conversationId,
        body: "replying",
        clientId: `reply-${run}`,
        threadRootId: root!.id as MessageId,
        alsoSentToRoom: true,
      })
      yield* check(reply.alsoSentToRoom && reply.threadRootId === root!.id, "reply is in the thread")
      const thread = yield* a["threads.list"]({ rootMessageId: root!.id, beforeSeq: null, limit: 50 })
      yield* check(thread.root.replyCount === 1 && thread.replies.length === 1, "reply count 1")
      const main = yield* a["messages.list"]({ conversationId: room.conversationId, beforeSeq: null, limit: 50 })
      yield* check(main.length === 2, "reply also shows in the room")
      const other = yield* a["messages.send"]({
        conversationId: room.conversationId,
        body: "only in thread",
        clientId: `thr-${run}`,
        threadRootId: root!.id as MessageId,
        alsoSentToRoom: false,
      })
      const main2 = yield* a["messages.list"]({ conversationId: room.conversationId, beforeSeq: null, limit: 50 })
      yield* check(main2.length === 2 && other.seq === 3, "thread-only reply stays out of the room")
    }),
  )

  yield* step(
    "mention puts an item in the Inbox and an event on the wire",
    Effect.gen(function* () {
      const from = bobEvents.length
      yield* a["messages.send"]({
        conversationId: room2.conversationId,
        body: `hi @bob_${run} look`,
        clientId: `ment-${run}`,
        threadRootId: null,
        alsoSentToRoom: false,
      })
      yield* nextEvent("InboxCreated", from)
      const items = yield* b["inbox.list"]({ beforeCreatedAt: null, limit: 20 })
      const item = items.find((i) => i.kind === "mention")
      yield* check(item !== undefined && item.conversationId === room2.conversationId, "bob has a mention item")
      const own = yield* a["inbox.list"]({ beforeCreatedAt: null, limit: 20 })
      yield* check(own.filter((i) => i.kind === "mention").length === 0, "alice has none (not for self)")
      const g = (yield* b["home.list"]({})).find((r) => r.type === "group")
      yield* check(g?.type === "group" && g.mentioned, "@ marker on the Group row")
    }),
  )

  yield* step(
    "a chat opens once and reuses itself",
    Effect.gen(function* () {
      const c1 = yield* a["chats.open"]({ personId: bob.person.id })
      const c2 = yield* b["chats.open"]({ personId: alice.person.id })
      yield* check(c1.id === c2.id, "same conversation")
    }),
  )

  yield* step(
    "presence: heartbeat makes the person online",
    Effect.gen(function* () {
      yield* b["me.heartbeat"]({ clientId: "smoke", idle: false })
      const members = yield* a["groups.members"]({ groupId: group.id })
      const status = members.people.find((p) => p.person.id === bob.person.id)?.status
      yield* check(status?.presence === "online", `presence=${status?.presence}`)
    }),
  )

  yield* step(
    "a non-member can't read or send",
    Effect.gen(function* () {
      const carol = yield* signUp(baseUrl, {
        email: `carol-${run}@example.com`,
        password: "correct horse",
        handle: `carol_${run}`,
        displayName: "Carol",
      })
      const c: Client = yield* connect(baseUrl, carol.token)
      const read = yield* c["messages.list"]({ conversationId: room.conversationId, beforeSeq: null, limit: 10 }).pipe(
        Effect.flip,
      )
      const send = yield* c["messages.send"]({
        conversationId: room.conversationId,
        body: "let me in",
        clientId: `carol-${run}`,
        threadRootId: null,
        alsoSentToRoom: false,
      }).pipe(Effect.flip)
      yield* check(read._tag === "Forbidden" && send._tag === "Forbidden", `${read._tag}/${send._tag}`)
    }),
  )

  yield* step(
    "a used ticket is refused",
    Effect.gen(function* () {
      const ticket = yield* wsTicket(baseUrl, alice.token)
      const res1 = yield* Effect.promise(() => fetch(`${baseUrl}/rpc?ticket=${ticket}`))
      const res2 = yield* Effect.promise(() => fetch(`${baseUrl}/rpc?ticket=${ticket}`))
      // The first fetch is not a WebSocket upgrade (any answer but 401 means it got past the ticket); the second must be refused.
      yield* check(res1.status !== 401 && res2.status === 401, `${res1.status}/${res2.status}`)
      void connectWithTicket
    }),
  )

  if (process.env["SMOKE_BOT"] === "1") yield* botSteps(baseUrl, a, run, step)

  yield* Fiber.interrupt(listener)
}).pipe(Effect.scoped)

await Effect.runPromise(program)
console.log(failed === 0 ? "ALL PASS" : `${failed} step(s) FAILED`)
process.exit(failed === 0 ? 0 : 1)
