import { Unauthenticated, type SessionId } from "@nawah/contracts"
import { it } from "@effect/vitest"
import { Deferred, Effect, Fiber } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { flush, person, signedUp, TestApp } from "../../test/support.ts"
import { deviceLabel, sha256 } from "../util.ts"
import { AuthService, TICKET_TTL_MS } from "./AuthService.ts"

const NONE = "" as SessionId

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
      expect(again).toMatchObject({ _tag: "Taken", field: "email" })
      const sameHandle = yield* Effect.flip(
        auth.signUp({ email: "new@test.dev", password: "correct horse", handle: p.handle, displayName: "x" }),
      )
      expect(sameHandle).toMatchObject({ _tag: "Taken", field: "handle" })
    }),
  )

  it.effect("without a handle, picks a free one from the name, else the email", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const a = yield* auth.signUp({ email: "x1@test.dev", password: "correct horse", displayName: "Zed Quill" })
      expect(a.person.handle).toBe("zedquill")
      const b = yield* auth.signUp({ email: "x2@test.dev", password: "correct horse", displayName: "Zed Quill" })
      expect(b.person.handle).toMatch(/^zedquill_\d{4}$/)
      const c = yield* auth.signUp({ email: "ruth.k@test.dev", password: "correct horse", displayName: "علي" })
      expect(c.person.handle).toBe("ruthk")
      // A name kept for summary folders stays kept with any number after it.
      const d = yield* auth.signUp({ email: "x3@test.dev", password: "correct horse", displayName: "nawah_sum_x" })
      expect(d.person.handle).toMatch(/^user(_\d{4})?$/)
    }),
  )

  it.effect("racing sign-ups without a handle all get one: a picked handle lost to the race is picked again", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const results = yield* Effect.all(
        Array.from({ length: 8 }, (_, i) =>
          Effect.exit(auth.signUp({ email: `race${i}@test.dev`, password: "correct horse", displayName: "Race Twin" })),
        ),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(8)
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
      expect(a.expiresAt).toBe(30 * 86_400_000)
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
      const p = yield* signedUp("tic")
      const t1 = yield* auth.issueTicket(p.token)
      expect((yield* auth.redeemTicket(t1)).personId).toBe(p.person.id)
      expect((yield* Effect.flip(auth.redeemTicket(t1)))._tag).toBe("Unauthenticated")

      const t2 = yield* auth.issueTicket(p.token)
      yield* TestClock.adjust(TICKET_TTL_MS + 1)
      expect((yield* Effect.flip(auth.redeemTicket(t2)))._tag).toBe("Unauthenticated")
      expect((yield* Effect.flip(auth.redeemTicket("made-up")))._tag).toBe("Unauthenticated")
      expect((yield* Effect.flip(auth.issueTicket("not-a-token")))._tag).toBe("Unauthenticated")
    }),
  )

  it.effect("a ticket issued before sign-out, or for an expired session, is refused", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const sql = yield* SqlClient.SqlClient
      const a = yield* signedUp("out")
      const ticket = yield* auth.issueTicket(a.token)
      yield* auth.signOut(a.token)
      expect((yield* Effect.flip(auth.redeemTicket(ticket)))._tag).toBe("Unauthenticated")

      const b = yield* signedUp("exp")
      const ticketB = yield* auth.issueTicket(b.token)
      yield* sql`UPDATE sessions SET expires_at = 0 WHERE person_id = ${b.person.id}`
      expect((yield* Effect.flip(auth.redeemTicket(ticketB)))._tag).toBe("Unauthenticated")
    }),
  )

  it.effect("of many racing redeems of one ticket, exactly one wins", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const p = yield* signedUp("race")
      const ticket = yield* auth.issueTicket(p.token)
      const results = yield* Effect.all(
        Array.from({ length: 10 }, () => Effect.result(auth.redeemTicket(ticket))),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
    }),
  )

  it.effect("signing in purges expired sessions", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const sql = yield* SqlClient.SqlClient
      const old = yield* signedUp("old")
      const kept = yield* signedUp("kept")
      yield* sql`UPDATE sessions SET expires_at = 0 WHERE person_id = ${old.person.id}`
      yield* auth.signIn({ email: `${kept.person.handle}@test.dev`, password: "correct horse" })
      expect(yield* sql`SELECT 1 FROM sessions WHERE person_id = ${old.person.id}`).toEqual([])
      expect(yield* sql`SELECT 1 FROM sessions WHERE person_id = ${kept.person.id}`).toHaveLength(2)
    }),
  )

  it.effect("sessions are indexed by person", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const rows = yield* sql<{ indexdef: string }>`SELECT indexdef FROM pg_indexes WHERE tablename = 'sessions'`
      expect(rows.some((r) => r.indexdef.includes("(person_id)"))).toBe(true)
    }),
  )
  /** Two sessions of one person (the second is "current"), plus a stranger's session. */
  const twoSessions = Effect.gen(function* () {
    const auth = yield* AuthService
    const a = yield* signedUp("sess")
    const b = yield* auth.signIn({ email: `${a.person.handle}@test.dev`, password: "correct horse" }, "Safari on iOS")
    const stranger = yield* signedUp("other")
    const bId = (yield* auth.sessions(a.person.id, NONE)).find((s) => s.device === "Safari on iOS")!.id
    return { auth, a, b, stranger, bId }
  })

  it.effect("sessions lists my unexpired sessions newest first, marks the current one, and keeps the device", () =>
    Effect.gen(function* () {
      const { auth, a, bId } = yield* twoSessions
      const list = yield* auth.sessions(a.person.id, bId)
      expect(list.map((s) => [s.device, s.current])).toEqual([
        ["Safari on iOS", true],
        [null, false],
      ])
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE sessions SET expires_at = 0 WHERE id = ${bId}`
      expect(yield* auth.sessions(a.person.id, bId)).toHaveLength(1)
    }),
  )

  it.effect("revokeSession signs out only my own session; another person's id is NotFound and still works", () =>
    Effect.gen(function* () {
      const { auth, a, b, stranger, bId } = yield* twoSessions
      const [strangerSession] = yield* auth.sessions(stranger.person.id, NONE)
      expect((yield* Effect.flip(auth.revokeSession(a.person.id, strangerSession!.id)))._tag).toBe("NotFound")
      expect(yield* auth.authenticate(stranger.token)).toBe(stranger.person.id)
      yield* auth.revokeSession(a.person.id, bId)
      expect((yield* Effect.flip(auth.authenticate(b.token)))._tag).toBe("Unauthenticated")
      expect(yield* auth.authenticate(a.token)).toBe(a.person.id)
      expect((yield* Effect.flip(auth.revokeSession(a.person.id, bId)))._tag).toBe("NotFound")
    }),
  )

  it.effect("revokeSession ends the revoked session's open socket at once", () =>
    Effect.gen(function* () {
      const { auth, b, a, bId } = yield* twoSessions
      const fiber = yield* Effect.forkChild(auth.sessionEnded(sha256(b.token)))
      yield* flush
      expect(fiber.pollUnsafe()).toBeUndefined()
      yield* auth.revokeSession(a.person.id, bId)
      yield* flush
      expect(fiber.pollUnsafe()).toBeDefined()
    }),
  )

  it.effect("revokeOtherSessions keeps the current session, ends the others, and leaves other people alone", () =>
    Effect.gen(function* () {
      const { auth, a, b, stranger, bId } = yield* twoSessions
      yield* auth.revokeOtherSessions(a.person.id, bId)
      expect(yield* auth.authenticate(b.token)).toBe(a.person.id)
      expect((yield* Effect.flip(auth.authenticate(a.token)))._tag).toBe("Unauthenticated")
      expect(yield* auth.authenticate(stranger.token)).toBe(stranger.person.id)
    }),
  )

  it.effect("changePassword: a wrong current password is refused and nothing changes", () =>
    Effect.gen(function* () {
      const { auth, a, b, bId } = yield* twoSessions
      const sql = yield* SqlClient.SqlClient
      const before = yield* sql`SELECT password_hash FROM people WHERE id = ${a.person.id}`
      expect(
        yield* Effect.flip(auth.changePassword(a.person.id, bId, "not the password", "brand new pass")),
      ).toMatchObject({
        _tag: "Invalid",
        message: "Wrong password",
      })
      expect(yield* sql`SELECT password_hash FROM people WHERE id = ${a.person.id}`).toEqual(before)
      expect(yield* auth.authenticate(a.token)).toBe(a.person.id)
      expect(yield* auth.authenticate(b.token)).toBe(a.person.id)
    }),
  )

  it.effect("a sign-in that read the old password while a password change commits gets no session", () =>
    Effect.gen(function* () {
      const { auth, a, bId } = yield* twoSessions
      const sql = yield* SqlClient.SqlClient
      const email = `${a.person.handle}@test.dev`
      const updated = yield* Deferred.make<void>()
      const commit = yield* Deferred.make<void>()
      // changePassword's transaction, held open between its update and its commit.
      const change = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`UPDATE people SET password_hash = 'changed' WHERE id = ${a.person.id}`
            yield* sql`DELETE FROM sessions WHERE person_id = ${a.person.id} AND id <> ${bId}`
            yield* Deferred.succeed(updated, undefined)
            yield* Deferred.await(commit)
          }),
        )
        .pipe(Effect.forkChild)
      yield* Deferred.await(updated)
      // The old hash is still the committed one, so this sign-in verifies against it.
      const signIn = yield* auth.signIn({ email, password: "correct horse" }).pipe(Effect.flip, Effect.forkChild)
      // Real time (TestClock is frozen): long enough for an unguarded sign-in to finish its insert.
      yield* Effect.promise(() => new Promise((r) => setTimeout(r, 500)))
      yield* Deferred.succeed(commit, undefined)
      yield* Fiber.join(change)
      expect((yield* Fiber.join(signIn))._tag).toBe("Unauthenticated")
      const left = yield* sql<{ id: string }>`SELECT id FROM sessions WHERE person_id = ${a.person.id}`
      expect(left.map((r) => r.id)).toEqual([bId])
    }),
  )

  it.effect("changePassword sets the new password and signs out every other session but not the current one", () =>
    Effect.gen(function* () {
      const { auth, a, b, bId } = yield* twoSessions
      yield* auth.changePassword(a.person.id, bId, "correct horse", "brand new pass")
      expect(yield* auth.authenticate(b.token)).toBe(a.person.id)
      expect((yield* Effect.flip(auth.authenticate(a.token)))._tag).toBe("Unauthenticated")
      const email = `${a.person.handle}@test.dev`
      expect((yield* Effect.flip(auth.signIn({ email, password: "correct horse" })))._tag).toBe("Unauthenticated")
      expect((yield* auth.signIn({ email, password: "brand new pass" })).person.id).toBe(a.person.id)
    }),
  )
})

it("deviceLabel names the browser and system, or nothing", () => {
  const chromeMac =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
  const safariIos =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
  expect(deviceLabel(chromeMac)).toBe("Chrome on macOS")
  expect(deviceLabel(safariIos)).toBe("Safari on iOS")
  expect(deviceLabel("Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0")).toBe("Firefox on Linux")
  expect(deviceLabel("okhttp/4.12.0")).toBe("Nawah app")
  expect(deviceLabel("Nawah/1 CFNetwork/1494 Darwin/23")).toBe("Nawah app on iOS")
  expect(deviceLabel("curl/8.0")).toBeNull()
  expect(deviceLabel(undefined)).toBeNull()
})
