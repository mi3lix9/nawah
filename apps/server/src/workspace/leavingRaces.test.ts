import { it } from "@effect/vitest"
import { Deferred, Effect, Fiber } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botOf, companyApp, hired, inside, mainGroup, otherGroup, tag } from "../../test/workspace.ts"
import { dropRows } from "../groups/membership.ts"
import { GroupService } from "../groups/GroupService.ts"
import { asMember } from "../util.ts"

/** Holds `who`'s Bot lock until `start`ed work waits for it, then runs `meanwhile` and lets go. Answers what `start` came to. */
const behindLock = <R, R2>(
  who: string,
  start: Effect.Effect<string, never, R>,
  meanwhile: Effect.Effect<unknown, unknown, R2>,
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const [held, go] = [yield* Deferred.make<void>(), yield* Deferred.make<void>()]
    const holder = yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`SELECT pg_advisory_xact_lock(hashtext(${"bots:" + who}))`
          yield* Deferred.succeed(held, undefined)
          yield* Deferred.await(go)
        }),
      )
      .pipe(Effect.forkChild)
    yield* Deferred.await(held)
    const waiting = yield* start.pipe(Effect.forkChild)
    const waits = Effect.map(
      sql`SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`,
      (r) => r.length > 0,
    )
    for (let i = 0; !(yield* waits); i++) {
      expect(i).toBeLessThan(200)
      yield* TestClock.withLive(Effect.sleep("25 millis"))
    }
    yield* meanwhile
    yield* Deferred.succeed(go, undefined)
    yield* Fiber.join(holder)
    return yield* Fiber.join(waiting)
  })

it.layer(companyApp(), { timeout: 120_000 })("leaving another Group while something else happens", (it) => {
  it.effect("a Bot isn't added for someone who just left", () =>
    Effect.gen(function* () {
      const [ann, ben] = yield* hired("ann", "ben")
      const club = yield* otherGroup("Club", ann!, ben!)
      const { bot } = yield* botOf(ben!)
      const sql = yield* SqlClient.SqlClient
      const add = (yield* GroupService).addBot(ben!.id, club.id, bot.id)
      expect(yield* behindLock(ben!.id, tag(add), dropRows(sql, club.id, ben!.id))).toBe("Forbidden")
      expect(yield* inside(club.id)).toEqual(new Set([ann!.id]))
    }),
  )

  it.effect("who becomes its owner as they leave stays, so it never has an owner who isn't in it", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const [ann, ben, cy] = yield* hired("ann", "ben", "cy")
      const groups = yield* GroupService
      const club = yield* otherGroup("Club", ann!, ben!, cy!)
      // The owner is removed from the company, and ben is next in line.
      const removed = groups.removeMember(boss, home, asMember(ann!.id))
      expect(yield* behindLock(ben!.id, tag(groups.leave(ben!.id, club.id)), removed)).toBe("Invalid")
      expect(yield* inside(club.id)).toEqual(new Set([ben!.id, cy!.id]))
    }),
  )
})
