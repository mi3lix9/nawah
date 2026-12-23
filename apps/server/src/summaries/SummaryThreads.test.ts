import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { fakeConnector, setCapabilities, until } from "../../test/bots.ts"
import { done, SUMMARY_READY, summaryWorld, type SummaryWorld } from "../../test/summaries.ts"
import { TestApp } from "../../test/support.ts"
import { KEEP_ASK_MS, SummaryThreads } from "./SummaryThreads.ts"

const sweep = Effect.flatMap(Effect.service(SummaryThreads), (t) => t.round)
/** Its computer goes away with the test: a sweep of the next one would wait for an answer. */
const world = Effect.tap(summaryWorld(), (w) => Effect.addFinalizer(() => w.fake.drop))
const deletedOn = (fake: SummaryWorld["fake"]) =>
  fake.commands.flatMap((c) => (c._tag === "DeleteThread" ? [c.t3ThreadId as string] : []))
const kept = (w: SummaryWorld) =>
  w.sql<{ t3ThreadId: string }>`SELECT t3_thread_id FROM summary_threads WHERE connector_id = ${w.connectorId}`

it.layer(TestApp, { timeout: 240_000 })("SummaryThreads", (it) => {
  it.effect("a reading's T3 thread is deleted once it is over, and never before", () =>
    Effect.gen(function* () {
      const w = yield* world
      yield* w.talk(10)
      const { t3 } = yield* w.read
      yield* sweep
      expect(deletedOn(w.fake)).toEqual([])
      yield* w.publish()
      yield* sweep
      expect(deletedOn(w.fake)).toEqual([t3])
      expect(yield* kept(w)).toEqual([])
      yield* sweep
      expect(deletedOn(w.fake)).toEqual([t3])
    }),
  )

  it.effect("a follow-up's thread stays for the next question, and goes when its message is closed", () =>
    Effect.gen(function* () {
      const w = yield* world
      yield* w.say(w.ben, "hello")
      const first = yield* w.nextStart(w.askAs(w.catRpc, "What?"))
      yield* w.finish("It was said")
      yield* sweep
      expect(deletedOn(w.fake)).toEqual([])
      const second = yield* w.nextStart(w.askAs(w.catRpc, "And then?"))
      expect(second.t3ThreadId).toBe(first.t3)
      yield* w.finish("Nothing")
      for (const m of yield* w.catRpc["privateMessages.list"]({ conversationId: w.cid }))
        yield* w.catRpc["privateMessages.close"]({ id: m.id })
      yield* sweep
      expect(deletedOn(w.fake)).toEqual([first.t3])
      // Nothing goes on in a thread that is gone.
      const third = yield* w.nextStart(w.askAs(w.catRpc, "Again?"))
      expect(third.t3ThreadId).toBeNull()
    }),
  )

  it.effect("a follow-up's thread goes after a day, and at once when what it was told is deleted", () =>
    Effect.gen(function* () {
      const w = yield* world
      const secret = yield* w.say(w.ben, "swordfish")
      const first = yield* w.nextStart(w.askAs(w.catRpc, "What?"))
      yield* w.finish("A word")
      yield* w.remove(w.ben, secret.id)
      yield* sweep
      expect(deletedOn(w.fake)).toEqual([first.t3])
      const second = yield* w.nextStart(w.askAs(w.catRpc, "And?"))
      yield* w.finish("Nothing")
      yield* sweep
      expect(deletedOn(w.fake)).toEqual([first.t3])
      yield* w.sql`UPDATE bot_turns SET ended_at = ended_at - ${KEEP_ASK_MS} WHERE bot_id = ${w.bot.id}`
      yield* sweep
      expect(deletedOn(w.fake)).toEqual([first.t3, second.t3])
    }),
  )

  it.effect("a computer that was off deletes when it is back, even after its Bot was deleted", () =>
    Effect.gen(function* () {
      const w = yield* world
      yield* w.talk(10)
      const { t3 } = yield* w.read
      yield* w.fake.drop
      yield* w.sql`DELETE FROM bot_turns WHERE bot_id = ${w.bot.id}`
      yield* sweep
      expect(yield* kept(w)).toHaveLength(1)
      const back = yield* fakeConnector(w.connectorId)
      yield* setCapabilities(w.connectorId, SUMMARY_READY)
      yield* sweep
      yield* until(
        () => deletedOn(back),
        (d) => d.length === 1,
      )
      expect(deletedOn(back)).toEqual([t3])
      yield* w.fake.emit(w.bot.id, done("late")).pipe(Effect.ignoreCause)
    }),
  )
})
