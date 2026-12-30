import type {
  Appeal,
  Decision,
  DecisionAction,
  DecisionId,
  MyDecision,
  ReportKind,
  ReportWho,
  Standing,
} from "@nawah/contracts"
import { APPEAL_ANSWER_MS, APPEAL_WINDOW_MS } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { now } from "../util.ts"

export interface CaseRow {
  readonly id: string
  readonly kind: ReportKind
  readonly targetId: string
  readonly subjectId: string | null
  readonly authorId: string | null
  readonly conversationId: string | null
  readonly groupId: string | null
  readonly excerpt: string
  readonly child: boolean
  readonly openedAt: number
  readonly closedAt: number | null
  readonly keep: boolean
}
export const CASE_COLUMNS =
  "rc.id, rc.kind, rc.target_id, rc.subject_id, rc.author_id, rc.conversation_id, rc.group_id, rc.excerpt, rc.child, rc.opened_at, rc.closed_at, rc.keep"

export interface DecisionRow {
  readonly id: string
  readonly caseId: string | null
  readonly subjectId: string | null
  readonly action: DecisionAction
  readonly kind: ReportKind
  readonly targetId: string
  readonly excerpt: string
  readonly reason: string
  readonly neutral: boolean
  readonly days: number | null
  readonly until: number | null
  readonly byId: string
  readonly moderator: boolean
  readonly at: number
  readonly appealText: string | null
  readonly appealAt: number | null
  readonly appealAccepted: boolean | null
  readonly appealReply: string | null
  readonly answeredAt: number | null
  readonly undoneAt: number | null
}
export const DECISION_COLUMNS =
  "d.id, d.case_id, d.subject_id, d.action, d.kind, d.target_id, d.excerpt, d.reason, d.neutral, d.days, d.until, d.by_id, d.moderator, d.at, d.appeal_text, d.appeal_at, d.appeal_accepted, d.appeal_reply, d.answered_at, d.undone_at"

const appealOf = (d: DecisionRow): Appeal | null =>
  d.appealAt === null
    ? null
    : {
        text: d.appealText ?? "",
        at: d.appealAt,
        dueAt: d.appealAt + APPEAL_ANSWER_MS,
        accepted: d.appealAccepted,
        reply: d.appealReply,
        answeredAt: d.answeredAt,
      }

export const toDecision = (d: DecisionRow, who: ReadonlyMap<string, ReportWho>): Decision => ({
  id: d.id as DecisionId,
  action: d.action,
  kind: d.kind,
  reason: d.reason,
  days: d.days,
  until: d.until,
  by: who.get(d.byId) ?? null,
  moderator: d.moderator,
  at: d.at,
  neutral: d.neutral,
  appeal: appealOf(d),
  undone: d.undoneAt !== null,
})

/** What takes something from a person: the others need no appeal. */
export const APPEALED: ReadonlySet<DecisionAction> = new Set(["delete", "suspend", "ban", "close", "remove-bot"])

export const toMine = (d: DecisionRow, t: number): MyDecision => ({
  id: d.id as DecisionId,
  action: d.action,
  kind: d.kind,
  // Which item it was would say as much as the reason.
  excerpt: d.neutral ? "" : d.excerpt,
  reason: d.neutral ? null : d.reason,
  at: d.at,
  until: d.until,
  appealUntil:
    APPEALED.has(d.action) && d.appealAt === null && d.undoneAt === null && d.at + APPEAL_WINDOW_MS > t
      ? d.at + APPEAL_WINDOW_MS
      : null,
  appeal: appealOf(d),
  undone: d.undoneAt !== null,
})

/** The suspension or ban that runs. */
export const standingOf = Effect.fnUntraced(function* (personId: string) {
  const sql = yield* SqlClient.SqlClient
  const [row] = yield* sql<{ kind: Standing["kind"]; until: number | null; decisionId: string }>`
    SELECT kind, until, decision_id FROM sanctions
    WHERE person_id = ${personId} AND (until IS NULL OR until > ${yield* now})`
  return row ? { kind: row.kind, until: row.until, decisionId: row.decisionId as DecisionId } : null
}, Effect.orDie)

/** The ban that keeps this person out, as they may read it; null when none does. */
export const banOf = Effect.fnUntraced(function* (personId: string) {
  const sql = yield* SqlClient.SqlClient
  const standing = yield* standingOf(personId)
  if (standing?.kind !== "banned") return null
  const [d] = yield* sql<DecisionRow>`
    SELECT ${sql.unsafe(DECISION_COLUMNS)} FROM decisions d WHERE d.id = ${standing.decisionId}`
  return d ? toMine(d, yield* now) : null
}, Effect.orDie)

/** Of a report `rc`: a decision whose appeal waits. */
export const appealWaits = (sql: SqlClient.SqlClient) => sql`EXISTS (
  SELECT 1 FROM decisions ap WHERE ap.case_id = rc.id AND ap.appeal_at IS NOT NULL AND ap.answered_at IS NULL)`
