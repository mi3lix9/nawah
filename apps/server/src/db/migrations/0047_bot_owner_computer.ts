import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * A Bot runs only on its owner's computer, and its modes hold (specs/bot-model/SPEC.md §1).
 * Nobody's requests start running on an owner's computer because of this: a Bot that ran only on the asker's computer
 * is closed to everyone but its owner, and turns meant for someone else's computer are stopped.
 */
export const botOwnerComputer = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const t = Date.now()

  yield* sql`DELETE FROM bot_grants g USING bots b WHERE b.id = g.bot_id AND b.runs_on = 'user' AND g.level <> 'blocked'`
  yield* sql`UPDATE bots SET use_access = 'owner', chat_access = 'owner', guest_access = 'off' WHERE runs_on = 'user'`

  // Turns on people's computers end here, with what they show: nobody follows them after the restart.
  const expired = yield* sql<{ id: string }>`
    UPDATE approvals a SET state = 'expired', decided_at = ${t} FROM bot_turns t
    WHERE t.id = a.turn_id AND t.runner_person_id IS NOT NULL AND a.state = 'pending' RETURNING a.id`
  if (expired.length > 0) {
    const ids = expired.map((a) => a.id)
    yield* sql`UPDATE messages SET body = 'Expired' WHERE kind = 'approval' AND ${sql.in("ref", ids)}`
    yield* sql`UPDATE inbox_items SET read_at = ${t} WHERE read_at IS NULL AND ${sql.in("approval_id", ids)}`
  }
  yield* sql`
    UPDATE messages m SET streaming = false, body = CASE WHEN m.body = '' THEN 'Stopped.' ELSE m.body || E'\n\nStopped.' END
    FROM bot_turns t WHERE t.reply_message_id = m.id AND t.runner_person_id IS NOT NULL AND m.streaming`
  yield* sql`
    UPDATE bot_turns SET state = 'stopped', ended_at = ${t}
    WHERE runner_person_id IS NOT NULL AND state IN ('queued', 'starting', 'running', 'awaiting-approval')`

  yield* sql`DELETE FROM approval_rules WHERE person_id IS NOT NULL`
  yield* sql`DROP TABLE bot_runners`
  yield* sql`ALTER TABLE bots DROP COLUMN runs_on`
  yield* sql`ALTER TABLE bot_turns DROP COLUMN runner_person_id`
  yield* sql`ALTER TABLE approval_rules DROP COLUMN person_id`

  // NULL: the Bot's own folder.
  yield* sql`ALTER TABLE bots ALTER COLUMN t3_project_id DROP NOT NULL, ALTER COLUMN t3_project_name DROP NOT NULL`
  yield* sql`ALTER TABLE bots ADD COLUMN gates_follow_mode boolean NOT NULL DEFAULT true`
  yield* sql`
    UPDATE bots SET gates_follow_mode = false
    WHERE gates ->> 'promise' IS DISTINCT FROM 'always' OR gates ->> 'spend' IS DISTINCT FROM 'always'`

  // The mode a turn started in, and whether the Bot moved since: its T3 thread is then on the old computer or project.
  yield* sql`ALTER TABLE bot_turns ADD COLUMN runtime_mode text, ADD COLUMN moved_away boolean NOT NULL DEFAULT false`
  yield* sql`ALTER TABLE approvals ADD COLUMN reason text, ADD COLUMN similar_rule text`
  yield* sql`ALTER TABLE approval_rules ADD COLUMN match text NOT NULL DEFAULT 'exact' CHECK (match IN ('exact', 'prefix'))`

  // A Bot's settings in one Group; NULL: the Bot's own.
  yield* sql`
    CREATE TABLE bot_places (
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      mode text CHECK (mode IN ('approval-required', 'auto-accept-edits', 'auto', 'full-access')),
      member_mode text CHECK (member_mode IN ('approval-required', 'auto-accept-edits', 'auto', 'full-access')),
      limit_mode text CHECK (limit_mode IN ('approval-required', 'auto-accept-edits', 'auto', 'full-access')),
      PRIMARY KEY (bot_id, group_id)
    )`
})
