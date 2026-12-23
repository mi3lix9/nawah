import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { normalizeSubject } from "./email.ts"

/** The outside person of a turn that answers one nobody can name: they wrote and got nothing, and share no T3 thread. */
export const UNKNOWN_CONTACT = "x_unknown"

/**
 * Of a message `m`: what `botId` may read on a turn that answers the outside person `contactId`. They wrote it, it went
 * out to them, or another Bot wrote it for this one: as the step this one asked for, or as the answer that woke it.
 * (Subqueries that give one value: Postgres may answer an EXISTS here by reading its whole table.)
 */
export const readableFor = (sql: SqlClient.SqlClient, botId: string, contactId: string) => sql`
  (m.visibility <> 'internal' AND COALESCE(m.author_id = ${contactId}
    OR (SELECT od.contact_id FROM outside_deliveries od WHERE od.message_id = m.id) = ${contactId}
    OR (m.kind = 'bot-reply' AND (
      (SELECT s.asked_by FROM bot_turns o JOIN team_steps s ON s.turn_id = o.id
       WHERE o.id = m.bot_turn_id AND o.contact_id = ${contactId} AND s.answers IS NULL LIMIT 1) = ${botId}
      OR (SELECT true FROM bot_turns mine
          WHERE mine.bot_id = ${botId} AND mine.contact_id = ${contactId} AND mine.trigger_message_id = m.id LIMIT 1))), false))`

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
