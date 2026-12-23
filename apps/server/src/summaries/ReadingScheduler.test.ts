import { it } from "@effect/vitest"
import { OPEN_RULES } from "@nawah/contracts"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { waitFor } from "../../test/bots.ts"
import { item, summaryWorld } from "../../test/summaries.ts"
import { makeTestApp, TestApp } from "../../test/support.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { readingRound } from "./ReadingScheduler.ts"
import { ReadingService } from "./ReadingService.ts"

it.layer(TestApp, { timeout: 120_000 })("ReadingScheduler", (it) => {
  it.effect("two rounds at once start one reading", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.talk(10)
      yield* w.nextStart(
        Effect.andThen(
          TestClock.adjust("11 minutes"),
          Effect.all([readingRound, readingRound, readingRound], { concurrency: "unbounded" }),
        ),
      )
      yield* readingRound
      expect(w.fake.starts()).toHaveLength(1)
    }),
  )

  it.effect("a reading that hangs is stopped after 10 minutes", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      yield* w.talk(10)
      yield* w.read
      yield* TestClock.adjust("10 minutes")
      yield* waitFor(
        w.sql<{ state: string }>`SELECT state FROM readings WHERE conversation_id = ${w.cid}`,
        (r) => r[0]?.state === "failed",
      )
      expect(w.fake.commands.some((c) => c._tag === "Stop")).toBe(true)
    }),
  )
})

const keeping = makeTestApp(PhotoStore.layerMemory, {
  owner: { ...OPEN_SETTINGS, rules: { ...OPEN_RULES, keepMessagesDays: 7 } },
})
it.layer(keeping, { timeout: 120_000 })("NAWAH_KEEP_MESSAGES_DAYS", (it) => {
  it.effect("a summary doesn't outlive the days its messages have", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const readings = yield* ReadingService
      // Not by the clock: days of it run every timer of the server.
      const age = (days: number) =>
        Effect.forEach(
          ["readings", "private_messages"],
          (table) =>
            w.sql`UPDATE ${w.sql(table)} SET created_at = created_at - ${days * 86_400_000} WHERE conversation_id = ${w.cid}`,
        )
      const said = yield* w.talk(10)
      yield* w.reading([item([said[0]!.id])])
      expect(yield* w.catRpc["privateMessages.list"]({ conversationId: w.cid })).toHaveLength(1)
      yield* age(6)
      yield* readings.prune
      expect(yield* w.catRpc["privateMessages.list"]({ conversationId: w.cid })).toHaveLength(1)
      yield* age(2)
      yield* readings.prune
      expect(yield* w.sql`SELECT 1 FROM readings WHERE conversation_id = ${w.cid} AND state = 'published'`).toEqual([])
      expect(yield* w.sql`SELECT 1 FROM private_messages WHERE conversation_id = ${w.cid}`).toEqual([])
    }),
  )
})
