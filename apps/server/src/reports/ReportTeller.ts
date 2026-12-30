import type { HomeRow, PersonId, ReportNotice } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { EmailSettings, sendWithResend } from "../connections/email.ts"
import { OutsideHttp } from "../connections/OutsideHttp.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { asMember, asPerson } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { mayReview } from "./files.ts"
import { ReportSignals } from "./ReportSignals.ts"

/** In English, for an app from before `InboxItem.notice`; this one says them in its own words. Never what was reported. */
const PREVIEW: Record<ReportNotice, string> = {
  "report-new": "A new report is waiting",
  "report-late": "A report has been waiting for almost a day",
  "report-appeal": "Someone appealed a decision",
  "report-acted": "We looked at your report and acted on it",
  "report-dismissed": "We looked at your report and found nothing against the rules",
  decision: "There is a decision about something of yours",
  "appeal-accepted": "Your appeal was accepted",
  "appeal-refused": "Your appeal was not accepted",
}
type ToReviewers = "report-new" | "report-late" | "report-appeal"

const EMAIL = {
  en: {
    "report-new": ["A new report", "Someone sent a report"],
    "report-late": ["A report is still waiting", "A report has been waiting for almost a day"],
    "report-appeal": ["A new appeal", "Someone appealed a decision"],
    where: (server: string) => `on ${server}. Open Settings › Server › Reports to answer it.`,
  },
  ar: {
    "report-new": ["بلاغ جديد", "وصل بلاغ جديد"],
    "report-late": ["بلاغ ما زال ينتظر", "ينتظر بلاغ منذ يوم تقريبًا"],
    "report-appeal": ["اعتراض جديد", "اعترض شخص على قرار"],
    where: (server: string) => `على ${server}. افتح الإعدادات › الخادم › البلاغات للرد عليه.`,
  },
}

/** Tells people about reports and decisions: Inbox, notification, email and their open apps (specs/safety/REPORTS.md §7). */
export class ReportTeller extends Context.Service<
  ReportTeller,
  {
    /** Whoever may read this report, by every way there is. */
    reviewers(caseId: string, notice: ToReviewers): Effect.Effect<void>
    /** Their app asks again what it shows. */
    changed(ids: ReadonlyArray<PersonId>): Effect.Effect<void>
    row(id: PersonId, row: HomeRow): Effect.Effect<void>
    /** One Inbox item for each. */
    people(ids: ReadonlyArray<string>, notice: ReportNotice): Effect.Effect<void>
    /** This report changed on the screens of whoever may read it. Nobody else hears that there is one. */
    moved(caseId: string): Effect.Effect<void>
  }
>()("@nawah/server/reports/ReportTeller") {
  static readonly layer = Layer.effect(
    ReportTeller,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const inbox = yield* InboxService
      const events = yield* LiveEvents
      const signals = yield* ReportSignals
      const http = yield* OutsideHttp
      const { resendApiKey } = yield* EmailSettings
      const { emailFrom, serverName, rules } = yield* OwnerSettingsRef
      const scope = yield* Effect.scope

      const everyReviewer = Effect.gen(function* () {
        const rows = yield* sql<{ id: PersonId }>`SELECT person_id AS id FROM report_reviewers`.pipe(Effect.orDie)
        const owner = yield* workspace.ownerId
        return [...new Set([...(owner === null ? [] : [owner]), ...rows.map((r) => r.id)])]
      })
      const whoMayRead = Effect.fnUntraced(function* (caseId: string) {
        const owner = yield* workspace.ownerId
        return yield* Effect.filter(yield* everyReviewer, (id) =>
          sql`SELECT 1 FROM report_cases rc WHERE rc.id = ${caseId} AND ${mayReview(sql, id, owner)}`.pipe(
            Effect.map((r) => r.length > 0),
            Effect.orDie,
          ),
        )
      })

      const put = Effect.fnUntraced(function* (
        ids: ReadonlyArray<string>,
        notice: ReportNotice,
        caseId: string | null,
      ) {
        const items = yield* inbox.create(
          ids.map((id) => ({
            personId: asPerson(id),
            kind: "mention" as const,
            actorId: asMember(id),
            notice,
            caseId,
            preview: PREVIEW[notice],
          })),
        )
        for (const item of items) yield* events.publish([item.personId], { _tag: "InboxCreated", item })
        yield* signals.tell(ids.map(asPerson))
      })

      const email = Effect.fnUntraced(function* (ids: ReadonlyArray<string>, notice: ToReviewers) {
        if (resendApiKey === null || emailFrom === null || ids.length === 0) return
        const words = EMAIL[rules.language === "ar" ? "ar" : "en"]
        const [subject, line] = words[notice] as [string, string]
        const server = serverName ?? "Nawah"
        for (const { to } of yield* sql<{ to: string }>`SELECT email AS to FROM people WHERE ${sql.in("id", ids)}`)
          yield* sendWithResend(resendApiKey, {
            from: emailFrom,
            to,
            subject: `${subject} · ${server}`,
            text: `${line} ${words.where(server)}`,
            messageId: `${Bun.randomUUIDv7()}@${emailFrom.split("@").at(-1)}`,
            inReplyTo: null,
            references: [],
          }).pipe(
            Effect.provideService(OutsideHttp, http),
            Effect.catchCause((cause) => Effect.logError("emailing about a report failed", cause)),
          )
      })

      const reviewers = Effect.fn("ReportTeller.reviewers")(function* (caseId: string, notice: ToReviewers) {
        const may = yield* whoMayRead(caseId)
        yield* put(may, notice, caseId)
        // In the background, so sending a report never waits on another service.
        yield* email(may, notice).pipe(Effect.ignoreCause, Effect.forkIn(scope))
      })

      return ReportTeller.of({
        reviewers,
        people: Effect.fn("ReportTeller.people")((ids: ReadonlyArray<string>, notice: ReportNotice) =>
          put(ids, notice, null),
        ),
        changed: signals.tell,
        row: (id, row) => events.publish([id], { _tag: "HomeRowUpserted", row }),
        moved: (caseId) => Effect.flatMap(whoMayRead(caseId), signals.tell),
      })
    }),
  )
}
