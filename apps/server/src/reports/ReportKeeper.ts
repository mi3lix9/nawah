import { REPORTS_KEPT_MS } from "@nawah/contracts"
import { Effect } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { channelPhotoKey } from "../channels/ChannelService.ts"
import { eraseConversation } from "../conversations/erase.ts"
import { everyHour } from "../conversations/ReceiptPruner.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { trashUnusedMedia } from "../media/trash.ts"
import { emptyTrash } from "../messages/MessagePruner.ts"
import { now } from "../util.ts"
import { ReportTeller } from "./ReportTeller.ts"
import { appealWaits } from "./rows.ts"

/** Before the 24 hours the policies promise are over. */
export const REMIND_MS = 20 * 60 * 60_000

/** One reminder for each report that is still open after REMIND_MS. */
export const remindOfReports = Effect.fn("remindOfReports")(function* () {
  const sql = yield* SqlClient.SqlClient
  const teller = yield* ReportTeller
  const t = yield* now
  const late = yield* sql<{ id: string }>`
    UPDATE report_cases SET reminded_at = ${t}
    WHERE closed_at IS NULL AND reminded_at IS NULL AND opened_at <= ${t - REMIND_MS} RETURNING id`
  for (const { id } of late) yield* teller.reviewers(id, "report-late")
  return late.length
}, Effect.orDie)

/**
 * Closed reports go after REPORTS_KEPT_MS, with their copies and files, and what a decision closed goes for good then.
 * Not one the owner keeps, nor one whose appeal waits. One about somebody whose account is gone goes once it is closed: it
 * was all that was left of them. Returns how many went.
 */
export const purgeReports = Effect.fn("purgeReports")(function* () {
  const sql = yield* SqlClient.SqlClient
  const store = yield* PhotoStore
  const t = yield* now
  const due = yield* sql<{ id: string }>`
    SELECT rc.id FROM report_cases rc
    WHERE NOT rc.keep AND (
      (rc.closed_at <= ${t - REPORTS_KEPT_MS} AND NOT ${appealWaits(sql)})
      OR (rc.closed_at IS NOT NULL AND EXISTS (
        SELECT 1 FROM accounts a WHERE a.id = rc.subject_id AND a.deleted_at IS NOT NULL)))
    ORDER BY rc.closed_at LIMIT 500`
  let gone = 0
  for (const { id } of due) {
    const done = yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const [still] = yield* sql`SELECT 1 FROM report_cases WHERE id = ${id} AND NOT keep FOR UPDATE`
          if (!still) return false
          const closed = yield* sql<{ id: string; conversationId: string }>`
            SELECT ch.id, ch.conversation_id FROM channels ch WHERE ch.id IN (
              SELECT x.channel_id FROM parked_channels x JOIN decisions d ON d.id = x.decision_id
              WHERE d.case_id = ${id} AND d.action = 'close')`
          for (const ch of closed) {
            yield* eraseConversation(ch.conversationId)
            yield* store.remove(channelPhotoKey(ch.id))
          }
          // GroupPurger takes it in its next round.
          yield* sql`
            UPDATE deleted_groups SET decision_id = NULL WHERE decision_id IN (SELECT id FROM decisions WHERE case_id = ${id})`
          const files = yield* sql<{ id: string }>`
            DELETE FROM report_files WHERE case_id = ${id} RETURNING media_id AS id`
          yield* sql`DELETE FROM report_cases WHERE id = ${id}`
          yield* trashUnusedMedia(files.map((f) => f.id))
          return true
        }),
      )
      .pipe(Effect.catchCause((cause) => Effect.logError(`removing report ${id} failed`, cause).pipe(Effect.as(false))))
    if (done) gone++
  }
  // Nobody is left whom these decisions are about; what they were about isn't kept either.
  yield* sql`DELETE FROM decisions WHERE case_id IS NULL AND NOT EXISTS (SELECT 1 FROM people p WHERE p.id = subject_id)`
  yield* sql`DELETE FROM sanctions WHERE until <= ${t}`
  yield* sql`DELETE FROM banned_emails WHERE until <= ${t}`
  if (gone > 0) yield* emptyTrash()
  return gone
}, Effect.orDie)

/** On whichever runner owns the singleton. */
export const ReportKeeper = Singleton.make(
  "ReportKeeper",
  everyHour(Effect.andThen(remindOfReports(), purgeReports()), "reminding of reports and removing old ones"),
)
