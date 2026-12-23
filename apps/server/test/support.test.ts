import { it } from "@effect/vitest"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { Presence } from "../src/presence/Presence.ts"
import { eventually, person, TestApp } from "./support.ts"

it.layer(TestApp, { timeout: 120_000 })("the test app", (it) => {
  it.effect("still answers after a long clock jump while Postgres is slow", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const presence = yield* Presence.client
      const ann = yield* person("ann")
      // A refresh of the cluster's shard locks writes to `cluster_runners`: held here, it can't finish during the jump.
      yield* sql.withTransaction(
        Effect.andThen(sql`LOCK TABLE cluster_runners IN EXCLUSIVE MODE`, TestClock.adjust("3 hours")),
      )
      const call = yield* Effect.forkChild(presence(ann.id).Heartbeat({ clientId: "tab", idle: false }))
      const exit = yield* eventually(
        Effect.sync(() => call.pollUnsafe()),
        (e) => e !== undefined,
      )
      expect(exit?._tag).toBe("Success")
    }),
  )
})
