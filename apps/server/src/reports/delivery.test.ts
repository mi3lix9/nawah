import { it } from "@effect/vitest"
import type { Person } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { fakeOutside } from "../../test/connections.ts"
import { caseOf, chat, msg, report, world } from "../../test/reports.ts"
import { eventually, makeTestApp, send } from "../../test/support.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { addPhone, pushApp, pushNow } from "../push/fixtures.ts"
import { remindOfReports } from "./ReportKeeper.ts"
import { ReportService } from "./ReportService.ts"

const SECRET_WORDS = "buy my watches"
const scene = Effect.gen(function* () {
  const [owner, ann, ben, trusted] = (yield* world("ann", "ben", "trusted")) as [Person, Person, Person, Person]
  yield* (yield* ReportService).setTrusted(owner.id, trusted.id, true)
  const c = yield* chat(ann, ben)
  return { owner, ann, ben, trusted, bad: yield* send(ben.id, c.id, SECRET_WORDS) }
})

const outside = fakeOutside()
const Mail = makeTestApp(PhotoStore.layerMemory, {
  outsideHttp: outside.layer,
  resendApiKey: "re_test",
  owner: { ...OPEN_SETTINGS, emailFrom: "nawah@acme.test" },
})
type Letter = { to: Array<string>; subject: string; text: string }
const letters = () => outside.state.calls.map((c) => c.json as Letter)

it.layer(Mail, { timeout: 120_000 })("the email about a report", (it) => {
  it.effect("goes to the owner and the trusted at once, once more at 20 hours, and says nothing of what it is", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { owner, ann, ben, trusted, bad } = yield* scene
      const emails = yield* sql<{ email: string }>`
        SELECT email FROM people WHERE ${sql.in("id", [owner.id, trusted.id])} ORDER BY email`
      const from = letters().length
      const sent = (n: number) =>
        eventually(
          Effect.sync(() => letters().slice(from)),
          (l) => l.length >= n,
        )
      yield* report(ann, msg(bad), "spam", "a note of mine")
      const first = yield* sent(2)
      expect(first.flatMap((l) => l.to).sort()).toEqual(emails.map((e) => e.email))
      const all = JSON.stringify(first)
      for (const hidden of [SECRET_WORDS, "a note of mine", ann.displayName, ben.displayName, yield* caseOf(msg(bad))])
        expect(all).not.toContain(hidden)

      yield* TestClock.adjust("20 hours")
      yield* remindOfReports()
      const late = (yield* sent(4)).slice(2)
      expect(late.map((l) => l.subject).every((s) => s.startsWith("A report is still waiting"))).toBe(true)
      yield* remindOfReports()
      yield* TestClock.adjust("1 second")
      expect(letters().slice(from)).toHaveLength(4)
    }),
  )
})

const push = await pushApp()
it.layer(push.layer, { timeout: 120_000 })("the notification about a report", (it) => {
  it.effect("reaches the owner's and the trusted person's phones, never the reported one's, without the words", () =>
    Effect.gen(function* () {
      const { owner, ann, ben, trusted, bad } = yield* scene
      const [o, t, b] = [yield* addPhone(owner), yield* addPhone(trusted), yield* addPhone(ben)]
      yield* pushNow
      const before = push.sentTo(b).length
      yield* report(ann, msg(bad))
      yield* pushNow
      for (const phone of [o, t]) {
        expect(push.sentTo(phone)).toHaveLength(1)
        expect(JSON.stringify(push.sentTo(phone))).not.toContain(SECRET_WORDS)
      }
      expect(push.sentTo(b)).toHaveLength(before)
    }),
  )
})
