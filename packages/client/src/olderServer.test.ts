import { AgentRpcs, ChatRpcs, ConsentRpcs, NawahRpcs, ReportRpcs } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Cause, Effect, Exit, Fiber, Layer, Stream } from "effect"
import { FetchHttpClient, HttpEffect } from "effect/http"
import { RpcClient, RpcSerialization, RpcServer } from "effect/rpc"
import { FakeDb } from "./fake/db.ts"
import { fakeHandlers } from "./fake/backend.ts"
import type { Call } from "./NawahClient.ts"
import { bootstrap, orOlder } from "./store.ts"

/** Today's client against a real RpcServer without `missing`, as JSON over (in-memory) HTTP. */
const against = (...missing: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const db = new FakeDb(() => 1_000)
    db.delay = 0
    // One of the demo's Bots has a name too short for the wire, which the demo never crosses.
    for (const [id, bot] of db.bots) if (bot.handle.length < 3) db.bots.set(id, { ...bot, handle: `${bot.handle}_bot` })
    const older = NawahRpcs.omit(...(missing as ReadonlyArray<"stickers.library">)) as unknown as typeof NawahRpcs
    const app = yield* RpcServer.toHttpEffect(older).pipe(
      Effect.provide([fakeHandlers(db), RpcSerialization.layerNdjson]),
    )
    const handler = HttpEffect.toWebHandler(app)
    const http = RpcClient.layerProtocolHttp({ url: "http://nawah.test/rpc" }).pipe(
      Layer.provide([
        FetchHttpClient.layer.pipe(
          Layer.provide(
            Layer.succeed(FetchHttpClient.Fetch, ((url: string | URL, init?: RequestInit) =>
              handler(new Request(url, init))) as typeof fetch),
          ),
        ),
        RpcSerialization.layerNdjson,
      ]),
    )
    // As `real.ts` makes it. The server has none of AgentRpcs, ChatRpcs, ConsentRpcs and ReportRpcs: one from before those too.
    return yield* RpcClient.make(NawahRpcs.merge(AgentRpcs, ChatRpcs, ConsentRpcs, ReportRpcs), { flatten: true }).pipe(
      Effect.provide(yield* Layer.build(http)),
    )
  })

describe("a server from before a method", () => {
  it.effect("without stickers: the bootstrap works, and stickers stay away", () =>
    Effect.gen(function* () {
      const client = yield* against("stickers.library", "stickers.changes")
      const call = client as unknown as Call
      const refused = yield* Effect.exit(call("stickers.library", {}))
      assert.isTrue(Exit.isFailure(refused) && Cause.hasDies(refused.cause))
      const r = yield* bootstrap(call)
      assert.strictEqual(r.stickers, null)
      assert.isAbove(r.home.length, 0)
      // The stream is refused too, and alone.
      const heard = yield* client("stickers.changes", undefined).pipe(
        Stream.catchCause(() => Stream.empty),
        Stream.runCollect,
      )
      assert.strictEqual(heard.length, 0)
    }),
  )
  it.effect("the other optional calls fall back the same way", () =>
    Effect.gen(function* () {
      const client = yield* against("folders.get", "statusRules.get", "channels.mine", "feed.savedIds", "stories.feed")
      const r = yield* bootstrap(client as unknown as Call)
      assert.deepStrictEqual([r.channels, r.savedPosts, r.stories, r.consents], [[], null, null, null])
      assert.notStrictEqual(r.stickers, null)
    }),
  )
  it.effect("another defect stays one, and an interruption interrupts", () =>
    Effect.gen(function* () {
      const died = yield* Effect.exit(Effect.die(new Error("bug")).pipe(orOlder(() => null)))
      assert.isTrue(Exit.isFailure(died) && Cause.hasDies(died.cause))
      const fiber = yield* Effect.never.pipe(
        orOlder(() => null),
        Effect.forkChild({ startImmediately: true }),
      )
      yield* Fiber.interrupt(fiber)
      const exit = yield* Fiber.await(fiber)
      assert.isTrue(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause))
    }),
  )
})
