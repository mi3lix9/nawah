import { it } from "@effect/vitest"
import { type EmailCodePurpose, OPEN_RULES } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { fakeOutside } from "../../test/connections.ts"
import { eventually, makeTestApp, person, TestApp } from "../../test/support.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { pruneRound } from "../conversations/ReceiptPruner.ts"
import { EMAIL_CODE, EmailCodes } from "./EmailCodes.ts"

const outside = fakeOutside()
const app = makeTestApp(PhotoStore.layerMemory, {
  outsideHttp: outside.layer,
  resendApiKey: "re_test",
  owner: {
    ...OPEN_SETTINGS,
    rules: { ...OPEN_RULES, email: true, emailDomains: ["acme.test"] },
    emailFrom: "codes@acme.test",
  },
})

/** The codes emailed to an address, oldest first. */
const codesTo = (email: string) =>
  outside.state.calls.flatMap((c) => {
    const { to, text } = c.json as { to: Array<string>; text: string }
    return to.includes(email) ? [/^\d{6}/.exec(text)![0]] : []
  })

/** Asks for a code and waits for its email: the address's `nth`. */
const ask = (email: string, nth = 1, purpose: EmailCodePurpose = "sign-up") =>
  Effect.gen(function* () {
    yield* (yield* EmailCodes).request(email, purpose, email)
    const all = yield* eventually(
      Effect.sync(() => codesTo(email)),
      (c) => c.length >= nth,
    )
    expect(all).toHaveLength(nth)
    return all[nth - 1]!
  })

/**
 * Asks for a code that must not be sent, then for one that must: codes go out in the background, so this gives a
 * wrongly sent one the time to show.
 */
const askInVain = (email: string, purpose: EmailCodePurpose, witness: string) =>
  Effect.gen(function* () {
    const before = codesTo(email).length
    yield* (yield* EmailCodes).request(email, purpose, email)
    yield* ask(witness)
    yield* Effect.promise(() => Bun.sleep(200))
    expect(codesTo(email)).toHaveLength(before)
  })

const wrong = (code: string) => (code === "000000" ? "000001" : "000000")

it.layer(app, { timeout: 120_000 })("EmailCodes", (it) => {
  it.effect("a code is stored hashed, works for its address and purpose, and only until it is spent", () =>
    Effect.gen(function* () {
      const codes = yield* EmailCodes
      const sql = yield* SqlClient.SqlClient
      const email = "ann@acme.test"
      const code = yield* ask(email)
      const rows = yield* sql`SELECT * FROM email_codes WHERE email = ${email}`
      expect(JSON.stringify(rows)).not.toContain(`"${code}"`)
      expect(yield* codes.check(email, "reset", code)).toBe(false)
      expect(yield* codes.check("bob@acme.test", "sign-up", code)).toBe(false)
      expect(yield* codes.check(email, "sign-up", code)).toBe(true)
      expect(yield* codes.spend(email, "sign-up", code)).toBe(true)
      expect(yield* codes.spend(email, "sign-up", code)).toBe(false)
      expect(yield* codes.check(email, "sign-up", code)).toBe(false)
    }),
  )

  it.effect("five wrong tries kill a code, also when sent at once", () =>
    Effect.gen(function* () {
      const codes = yield* EmailCodes
      const email = "tries@acme.test"
      const code = yield* ask(email)
      const guess = codes.check(email, "sign-up", wrong(code))
      yield* Effect.all(
        Array.from({ length: EMAIL_CODE.tries - 1 }, () => guess),
        { concurrency: "unbounded" },
      )
      expect(yield* codes.check(email, "sign-up", code)).toBe(true)
      yield* guess
      expect(yield* codes.check(email, "sign-up", code)).toBe(false)
      expect(yield* codes.spend(email, "sign-up", code)).toBe(false)
    }),
  )

  it.effect("a new code replaces the old one, and a code dies after ten minutes", () =>
    Effect.gen(function* () {
      const codes = yield* EmailCodes
      const email = "late@acme.test"
      const first = yield* ask(email)
      const second = yield* ask(email, 2)
      if (first !== second) expect(yield* codes.check(email, "sign-up", first)).toBe(false)
      expect(yield* codes.check(email, "sign-up", second)).toBe(true)
      yield* TestClock.adjust(EMAIL_CODE.ttlMs)
      expect(yield* codes.check(email, "sign-up", second)).toBe(false)
      expect(yield* codes.spend(email, "sign-up", second)).toBe(false)
    }),
  )

  it.effect("old codes go in the hourly round, without another one being sent; those of the last hour stay", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const kept = Effect.map(
        sql<{ email: string }>`SELECT email FROM email_codes WHERE email LIKE 'prune-%' ORDER BY email`,
        (rows) => rows.map((r) => r.email),
      )
      yield* ask("prune-old@acme.test")
      yield* TestClock.adjust("59 minutes")
      yield* ask("prune-new@acme.test")
      yield* pruneRound
      expect(yield* kept).toEqual(["prune-new@acme.test", "prune-old@acme.test"])
      yield* TestClock.adjust("1 minute")
      yield* pruneRound
      expect(yield* kept).toEqual(["prune-new@acme.test"])
    }),
  )

  it.effect("the sixth code in an hour for one address is silently not sent; the fifth still works", () =>
    Effect.gen(function* () {
      const email = "often@acme.test"
      let last = ""
      for (let i = 1; i <= EMAIL_CODE.perAddress; i++) last = yield* ask(email, i)
      yield* askInVain(email, "sign-up", "witness1@acme.test")
      expect(yield* (yield* EmailCodes).check(email, "sign-up", last)).toBe(true)
    }),
  )

  it.effect("sends nothing for an unknown account, another domain or a list of addresses, and doesn't say so", () =>
    Effect.gen(function* () {
      yield* askInVain("nobody@acme.test", "reset", "witness2@acme.test")
      yield* askInVain("ann@else.test", "sign-up", "witness3@acme.test")
      yield* askInVain("ann,bob@acme.test", "sign-up", "witness4@acme.test")
      const { handle } = yield* person("known")
      yield* ask(`${handle}@test.dev`, 1, "reset")
    }),
  )

  it.effect("one IP asks 20 times an hour, whatever the addresses", () =>
    Effect.gen(function* () {
      const codes = yield* EmailCodes
      for (let i = 0; i < EMAIL_CODE.perIp; i++) yield* codes.request(`ip${i}@else.test`, "reset", "10.0.0.1")
      expect((yield* Effect.flip(codes.request("ip@else.test", "reset", "10.0.0.1")))._tag).toBe("RateLimited")
      yield* codes.request("ip@else.test", "reset", "10.0.0.2")
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("a server that sends no email", (it) => {
  it.effect("says so", () =>
    Effect.gen(function* () {
      const codes = yield* EmailCodes
      expect((yield* Effect.flip(codes.request("ann@acme.test", "reset", "ip")))._tag).toBe("Invalid")
    }),
  )
})
