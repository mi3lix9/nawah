import { Unauthenticated } from "@nawah/contracts"
import { it } from "@effect/vitest"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { person, TestApp } from "../../test/support.ts"
import { AuthService, SESSION_TTL_MS, TICKET_TTL_MS } from "./AuthService.ts"

it.layer(TestApp, { timeout: 120_000 })("AuthService", (it) => {
  it.effect("signs up and in; a wrong password and an unknown email fail identically", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const p = yield* person("ann")
      const email = `${p.handle}@test.dev`
      const ok = yield* auth.signIn({ email, password: "correct horse" })
      expect(ok.person.id).toBe(p.id)
      const wrongPassword = yield* Effect.flip(auth.signIn({ email, password: "wrong horse!!" }))
      const wrongEmail = yield* Effect.flip(auth.signIn({ email: "nobody@test.dev", password: "correct horse" }))
      expect(wrongPassword).toBeInstanceOf(Unauthenticated)
      expect(wrongEmail).toEqual(wrongPassword)
    }),
  )

  it.effect("rejects a duplicate email or handle", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const p = yield* person("dup")
      const again = yield* Effect.flip(
        auth.signUp({
          email: `${p.handle}@test.dev`,
          password: "correct horse",
          handle: "other_handle",
          displayName: "x",
        }),
      )
      expect(again._tag).toBe("Conflict")
      const sameHandle = yield* Effect.flip(
        auth.signUp({ email: "new@test.dev", password: "correct horse", handle: p.handle, displayName: "x" }),
      )
      expect(sameHandle._tag).toBe("Conflict")
    }),
  )

  it.effect("a session lasts 30 days, then expires, and sign-out ends it", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const a = yield* auth.signUp({
        email: "exp@test.dev",
        password: "correct horse",
        handle: "exp_user",
        displayName: "E",
      })
      expect(yield* auth.authenticate(a.token)).toBe(a.person.id)
      // The clock can't be advanced 30 days (every scheduled tick would run), so move the session's expiry instead.
      const sql = yield* SqlClient.SqlClient
      expect(a.expiresAt).toBe(SESSION_TTL_MS)
      yield* sql`UPDATE sessions SET expires_at = 0 WHERE person_id = ${a.person.id}`
      expect((yield* Effect.flip(auth.authenticate(a.token)))._tag).toBe("Unauthenticated")

      const b = yield* auth.signUp({
        email: "out@test.dev",
        password: "correct horse",
        handle: "out_user",
        displayName: "O",
      })
      yield* auth.signOut(b.token)
      expect((yield* Effect.flip(auth.authenticate(b.token)))._tag).toBe("Unauthenticated")
      expect((yield* Effect.flip(auth.authenticate("not-a-token")))._tag).toBe("Unauthenticated")
    }),
  )

  it.effect("a ticket works once; a reused or expired ticket is refused", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const p = yield* person("tic")
      const t1 = yield* auth.issueTicket(p.id)
      expect(yield* auth.redeemTicket(t1)).toBe(p.id)
      expect((yield* Effect.flip(auth.redeemTicket(t1)))._tag).toBe("Unauthenticated")

      const t2 = yield* auth.issueTicket(p.id)
      yield* TestClock.adjust(TICKET_TTL_MS + 1)
      expect((yield* Effect.flip(auth.redeemTicket(t2)))._tag).toBe("Unauthenticated")
      expect((yield* Effect.flip(auth.redeemTicket("made-up")))._tag).toBe("Unauthenticated")
    }),
  )

  it.effect("of many racing redeems of one ticket, exactly one wins", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const p = yield* person("race")
      const ticket = yield* auth.issueTicket(p.id)
      const results = yield* Effect.all(
        Array.from({ length: 10 }, () => Effect.result(auth.redeemTicket(ticket))),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
    }),
  )
})
