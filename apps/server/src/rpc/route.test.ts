import { it } from "@effect/vitest"
import { Effect, Exit, Fiber, Stream } from "effect"
import { expect } from "vitest"
import { connect } from "../../scripts/client.ts"
import { baseUrl, Server } from "../../test/httpServer.ts"
import { send, signedUp } from "../../test/support.ts"
import { AuthService } from "../auth/AuthService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"

it.layer(Server, { timeout: 60_000 })("the /rpc socket follows its session", (it) => {
  it.effect("signing out closes the person's open socket: its stream ends and its next call fails", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const auth = yield* AuthService
        const ann = yield* signedUp("ann")
        const client = yield* connect(url, ann.token)
        expect((yield* client["me.get"]({})).person.id).toBe(ann.person.id)
        // A live stream only ends when the server closes the socket (the vitest timeout catches a socket that stays open).
        const live = yield* client["events.subscribe"]().pipe(Stream.runDrain, Effect.forkScoped)

        yield* auth.signOut(ann.token)
        yield* Fiber.await(live)
        expect(Exit.isFailure(yield* Effect.exit(client["me.get"]({})))).toBe(true)
      }),
    ),
  )

  it.effect(
    "a person's message over 8000 characters is refused at decode; the bot-html limit does not reach them",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const url = yield* baseUrl
          const ann = yield* signedUp("long")
          const { room } = yield* (yield* GroupService).create(ann.person.id, "Team", "general", [])
          const client = yield* connect(url, ann.token)
          const refused = yield* Effect.exit(
            client["messages.send"]({
              conversationId: room.conversationId,
              body: "x".repeat(8001),
              clientId: "client-long-1",
              threadRootId: null,
              alsoSentToRoom: false,
              replyToId: null,
            }),
          )
          expect(Exit.isFailure(refused)).toBe(true)
        }),
      ),
  )

  it.effect("a socket may heartbeat as 8 clients, not 9", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const ann = yield* signedUp("hb")
        const client = yield* connect(url, ann.token)
        for (let i = 0; i < 8; i++) yield* client["me.heartbeat"]({ clientId: `tab-${i}`, idle: false })
        // A known client keeps beating.
        yield* client["me.heartbeat"]({ clientId: "tab-0", idle: true })
        const error = yield* Effect.flip(client["me.heartbeat"]({ clientId: "tab-8", idle: false }))
        expect(error).toMatchObject({ _tag: "Invalid" })
      }),
    ),
  )

  it.effect("conversations.markAllDelivered over the socket delivers my rooms and nobody else's", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const ann = yield* signedUp("ann")
        const ben = yield* signedUp("ben")
        const { room } = yield* (yield* GroupService).create(ann.person.id, "Team", "general", [ben.person.id])
        yield* send(ann.person.id, room.conversationId, "hi")
        const client = yield* connect(url, ben.token)
        yield* client["conversations.markAllDelivered"]({})
        const seen = yield* (yield* ConversationService).get(ann.person.id, room.conversationId)
        expect(seen.receipts.find((r) => (r.memberId as string) === ben.person.id)).toMatchObject({
          deliveredSeq: 1,
          readSeq: 0,
        })
      }),
    ),
  )

  it.effect("an out-of-range beforeSeq is refused at decode and never reaches SQL; the socket stays usable", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const ann = yield* signedUp("big")
        const client = yield* connect(url, ann.token)
        // Decoding comes before any handler, so the conversation need not exist.
        const conversationId = "c_none" as never
        const exit = yield* Effect.exit(client["messages.list"]({ conversationId, beforeSeq: 1e10, limit: 10 }))
        expect(Exit.isFailure(exit) && String(exit.cause)).toContain("beforeSeq")
        expect((yield* client["me.get"]({})).person.id).toBe(ann.person.id)
      }),
    ),
  )
})
