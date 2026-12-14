import { it } from "@effect/vitest"
import { Effect, Exit, Fiber, Stream } from "effect"
import { expect } from "vitest"
import { connect } from "../../scripts/client.ts"
import { baseUrl, Server } from "../../test/httpServer.ts"
import { signedUp } from "../../test/support.ts"
import { AuthService } from "../auth/AuthService.ts"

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
})
