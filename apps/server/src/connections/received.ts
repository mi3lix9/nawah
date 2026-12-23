import { isOutsideMember } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { normalizeSubject } from "./email.ts"

/** An outside person nobody can name any more: they wrote and got nothing. */
export const UNKNOWN_CONTACT = "x_unknown"

/**
 * The outside person a turn answers, the same for its prompt, its T3 thread, its title and its tools; null: it answers
 * members. Whoever asked; or, for a turn that stands for the owner below their level (it carries a stranger's words),
 * whose Thread it is in or was started from. That is in the run's own record, since a run that shows nothing has no
 * Thread; a follow-up or a handed-on step has the run of its Thread.
 */
export const contactOfTurn = Effect.fn("contactOfTurn")(function* (sql: SqlClient.SqlClient, turnId: string) {
  const [turn] = yield* sql<{
    askerId: string | null
    forOwner: boolean
    runId: string | null
    conversationId: string
    threadRootId: string | null
    rootAuthorId: string | null
  }>`
    SELECT t.asker_id, t.automation_run_id AS run_id, t.conversation_id, t.thread_root_id,
           t.level <> 'owner' AND t.asker_id = b.owner_id AS for_owner, r.author_id AS root_author_id
    FROM bot_turns t JOIN bots b ON b.id = t.bot_id LEFT JOIN messages r ON r.id = t.thread_root_id
    WHERE t.id = ${turnId}`
  if (isOutsideMember(turn?.askerId ?? "")) return turn!.askerId
  if (!turn?.forOwner) return null
  if (isOutsideMember(turn.rootAuthorId ?? "")) return turn.rootAuthorId
  // Only a run that answers in place, or a Connection's, answers whoever's Thread it was started from.
  const runs = yield* sql<{ connection: boolean; contactId: string | null }>`
    SELECT COALESCE(au.when_json ->> '_tag', 'connection') = 'connection' AS connection,
           CASE WHEN COALESCE(au.when_json ->> '_tag', 'connection') = 'connection'
                  OR au.target_json ->> '_tag' = 'in-place' THEN p.author_id END AS contact_id
    FROM bot_turns o LEFT JOIN automation_runs ar ON ar.id = o.automation_run_id
      LEFT JOIN automations au ON au.id = ar.automation_id
      LEFT JOIN messages p ON p.id = ar.place_thread_root_id
    WHERE o.automation_run_id IS NOT NULL AND ${
      turn.runId === null
        ? // Not the outside person's own Thread, so it starts with the anchor of the Bot that ran.
          sql`o.bot_id = ${turn.rootAuthorId} AND o.conversation_id = ${turn.conversationId} AND o.thread_root_id = ${turn.threadRootId}`
        : sql`o.id = ${turnId}`
    }`
  const known = runs.find((r) => isOutsideMember(r.contactId ?? ""))
  return known?.contactId ?? (runs.some((r) => r.connection) ? UNKNOWN_CONTACT : null)
}, Effect.orDie)

/** Of a message `m`: the outside person `contactId` wrote it, or it went out to them. All that a turn for them may read. */
export const receivedBy = (sql: SqlClient.SqlClient, contactId: string) => sql`
  (m.author_id = ${contactId} OR EXISTS (
    SELECT 1 FROM outside_deliveries od WHERE od.message_id = m.id AND od.contact_id = ${contactId}))`

/**
 * What an outside person called their Thread; null when they didn't. Its title may be a member's or T3's since, and
 * says what the room thinks of them: only one that is still their own words may reach them. Else their subject as the
 * Thread's key keeps it, in lower case.
 */
export const subjectOf = Effect.fn("subjectOf")(function* (sql: SqlClient.SqlClient, rootId: string) {
  const rows = yield* sql<{ title: string | null; subject: string }>`
    SELECT r.thread_title AS title, substr(ot.thread_key, length('subject:' || oc.external_id || ':') + 1) AS subject
    FROM messages r JOIN outside_contacts oc ON oc.id = r.author_id
      JOIN outside_threads ot ON ot.root_message_id = r.id AND ot.contact_id = oc.id
        AND starts_with(ot.thread_key, 'subject:' || oc.external_id || ':')
    WHERE r.id = ${rootId} ORDER BY ot.created_at, ot.thread_key`
  const theirs = rows.map((r) => r.subject).filter((s) => s !== "(none)")
  const title = rows[0]?.title ?? null
  // A long one was cut to fit a title.
  if (title !== null && theirs.some((s) => s.startsWith(normalizeSubject(title)))) return title
  return theirs[0] ?? null
}, Effect.orDie)
