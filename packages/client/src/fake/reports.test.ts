import { assert, describe, it } from "@effect/vitest"
import { parityIssues } from "@nawah/ui/i18n"
import type { ReportTarget } from "@nawah/contracts"
import { Effect } from "effect"
import { NawahClient } from "../NawahClient.ts"
import { reportAr, reportEn } from "../reportWords.ts"
import { canReport, isReportedSticker, noticeOpens, noticeWords, suspension } from "../reports.ts"
import { applyBootstrap, bootstrap, emptyStore, type Store } from "../store.ts"
import { FakeDb, layerFake } from "./backend.ts"

const boot = Effect.gen(function* () {
  const { call } = yield* NawahClient
  return applyBootstrap(emptyStore, yield* bootstrap(call))
})
const on = <A, E>(db: FakeDb, body: Effect.Effect<A, E>) => body.pipe(Effect.provide(layerFake(db)))
const hasMessage = (db: FakeDb, text: string) => {
  const m = [...db.messages.values()].flat().find((x) => x.authorId !== db.meId && x.kind === "text" && x.body !== "")!
  return { m, target: { kind: "message", id: m.id } as ReportTarget, text }
}

describe("reports in the demo, as on the server", () => {
  it("English and Arabic match", () => assert.deepStrictEqual(parityIssues(reportEn, reportAr), []))

  it.effect("a report hides the message for me, waits on the screen, and its answer comes to the Inbox", () => {
    const db = new FakeDb()
    const { m, target } = hasMessage(db, "")
    return on(
      db,
      Effect.gen(function* () {
        const { call } = yield* NawahClient
        const store: Store = yield* boot
        assert.isTrue(canReport(store, m.authorId))
        assert.isFalse(canReport(store, db.meId))
        const { item, earlier } = yield* call("reports.preview", { target })
        assert.strictEqual(item.words, m.body)
        assert.isAtMost(earlier.length, 5)
        yield* call("reports.send", { target, reason: "spam", note: "", earlier: true })
        assert.isTrue(db.hidden.has(m.id))
        const again = yield* Effect.flip(call("reports.send", { target, reason: "spam", note: "", earlier: true }))
        assert.strictEqual(again._tag, "Conflict")
        const open = yield* call("reports.list", { closed: false, offset: 0 })
        assert.isTrue(open[0]!.child)
        const mine = open.find((c) => c.excerpt.startsWith(m.body.slice(0, 5)))!
        const decided = yield* call("reports.decide", {
          id: mine.id,
          action: "delete",
          reason: "Spam",
          days: null,
          deleteItem: false,
          madeUp: false,
        })
        assert.isNotNull(decided.case.closedAt)
        assert.isNotNull(db.find(m.id)!.deletedAt)
        const [told] = yield* call("inbox.list", { beforeCreatedAt: null, limit: 5 })
        assert.strictEqual(told!.notice, "report-acted")
        assert.strictEqual(noticeWords(told!), reportEn["report.n.report-acted"])
        assert.isNull(noticeOpens(told!))
      }),
    )
  })

  it.effect("suspended: I read and appeal, and write nothing", () =>
    on(
      new FakeDb(Date.now, { reports: "suspended" }),
      Effect.gen(function* () {
        const { call } = yield* NawahClient
        const store: Store = yield* boot
        assert.isNotNull(suspension(store, Date.now()))
        assert.isNull(suspension(store, Date.now() + 7 * 86_400_000))
        const [chat] = store.home.flatMap((r) => (r.type === "conversation" ? [r.conversation.id] : []))
        const refused = yield* Effect.flip(
          call("messages.send", {
            conversationId: chat!,
            body: "hi",
            clientId: "client-1",
            threadRootId: null,
            alsoSentToRoom: false,
          }),
        )
        assert.deepInclude(refused, { _tag: "Forbidden", code: "suspended" })
        const [d] = yield* call("reports.mine", {})
        const after = yield* call("reports.appeal", { decisionId: d!.id, text: "Sorry" })
        assert.isNull(after.appealUntil)
      }),
    ),
  )

  it.effect("banned: signing in says why, once more after the appeal; nobody answers reports: no Report button", () =>
    on(
      new FakeDb(Date.now, { reports: "none", signedOut: true }),
      Effect.gen(function* () {
        const client = yield* NawahClient
        const who = { email: "banned@nawah.dev", password: "password1" }
        const refused = yield* Effect.flip(client.signIn(who))
        assert.isNotNull(refused.ban?.appealUntil ?? null)
        const after = yield* client.appealBan({ ...who, text: "It wasn't me" })
        assert.isNull(after!.appealUntil)
        const store: Store = yield* boot
        assert.isFalse(canReport(store))
        assert.isFalse(isReportedSticker(store, "st_1"))
      }),
    ),
  )
})
