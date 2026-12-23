import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Where a Bot can be used, and its settings and notes per Group (specs/bot-model/SPEC.md §2). A Bot that nobody but its
 * owner can reach, and that is nowhere but in their Bot Chat, becomes "me"; every other one stays usable where it was.
 */
export const botKinds = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient

  yield* sql`
    ALTER TABLE bots
      ADD COLUMN kind text NOT NULL DEFAULT 'everywhere' CHECK (kind IN ('me', 'group', 'everywhere')),
      ADD COLUMN home_group_id text REFERENCES groups (id)`
  yield* sql`
    UPDATE bots b SET kind = 'me'
    WHERE b.chat_access = 'owner' AND b.guest_access = 'off'
      AND NOT EXISTS (SELECT 1 FROM group_members m WHERE m.member_id = b.id)
      AND NOT EXISTS (SELECT 1 FROM channel_members m WHERE m.member_id = b.id)
      -- Its owner calls it as a guest, which needs no guest access.
      AND NOT EXISTS (SELECT 1 FROM bot_turns t WHERE t.bot_id = b.id AND t.guest)
      AND NOT EXISTS (
        SELECT 1 FROM participants p JOIN conversations c ON c.id = p.conversation_id
        WHERE p.member_id = b.id AND NOT (c.kind = 'bot-chat' AND EXISTS (
          SELECT 1 FROM participants o WHERE o.conversation_id = c.id AND o.member_id = b.owner_id)))`
  // What a kind has no room for can't be stored, whichever code path tries.
  yield* sql`
    ALTER TABLE bots
      ADD CONSTRAINT bots_home CHECK ((kind = 'group') = (home_group_id IS NOT NULL)),
      ADD CONSTRAINT bots_closed CHECK (kind = 'everywhere' OR (chat_access = 'owner' AND guest_access = 'off'))`
  yield* sql`CREATE INDEX bots_home_group ON bots (home_group_id) WHERE home_group_id IS NOT NULL`

  // Whatever deletes a Group sends its Bots home first.
  yield* sql`
    CREATE FUNCTION bots_leave_deleted_group() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      UPDATE automations SET enabled = false, next_at = NULL
        WHERE bot_id IN (SELECT id FROM bots WHERE home_group_id = OLD.id);
      UPDATE bots SET kind = 'me', home_group_id = NULL WHERE home_group_id = OLD.id;
      RETURN OLD;
    END $$`
  yield* sql`
    CREATE TRIGGER bots_leave_deleted_group BEFORE DELETE ON groups
    FOR EACH ROW EXECUTE FUNCTION bots_leave_deleted_group()`

  yield* sql`
    ALTER TABLE bot_places
      ADD COLUMN reply_in text CHECK (reply_in IN ('mention', 'mention-or-reply')),
      ADD COLUMN use_access text CHECK (use_access IN ('owner', 'granted', 'members')),
      ADD COLUMN instructions text NOT NULL DEFAULT '',
      ADD COLUMN notes text NOT NULL DEFAULT ''`
  // The digest of the Group's instructions this turn's T3 thread got ('' once they were withdrawn).
  yield* sql`ALTER TABLE bot_turns ADD COLUMN place_instructions text`

  // Whose words a turn acts on (bots/threads.ts `Origin`), and whether it used what is the owner's alone: together they
  // say who may go on in its T3 thread. `quiet` shows only Approval cards in its room; `approval_id` is the decision a
  // follow-up turn goes on from.
  yield* sql`
    ALTER TABLE bot_turns ADD COLUMN origin text NOT NULL DEFAULT 'person', ADD COLUMN saw_private boolean NOT NULL DEFAULT false,
      ADD COLUMN quiet boolean NOT NULL DEFAULT false, ADD COLUMN approval_id text,
      ADD COLUMN contact_id text`
  yield* sql`ALTER TABLE team_runs ADD COLUMN origin text NOT NULL DEFAULT 'person', ADD COLUMN contact_id text`
  // Signs web chat visitors' tokens when WEB_CHAT_SECRET is unset, made at the first visitor.
  yield* sql`ALTER TABLE server_state ADD COLUMN web_chat_secret text`

  // What a call of one of Nawah's own tools will do (`ApprovalAction`). Text, not jsonb: arguments may hold a NUL.
  yield* sql`ALTER TABLE approvals ADD COLUMN action text`

  // What a restart needs of a turn that waits for an Approval (bots/Bot.ts `Waiting`), and whether T3's run of a turn that
  // is over must still be stopped, once the computer is back.
  yield* sql`ALTER TABLE bot_turns ADD COLUMN waiting jsonb, ADD COLUMN stop_owed boolean NOT NULL DEFAULT false`
  yield* sql`CREATE INDEX bot_turns_stop_owed ON bot_turns (connector_id) WHERE stop_owed`

  // What one Bot asks another for an outside person (teams/requestMachine.ts). `asked_in`: the turn that asked;
  // `parent_id`: the request that turn worked on itself; `told_at`: the asker has the outcome, or nobody needs it.
  yield* sql`
    CREATE TABLE team_requests (
      id text PRIMARY KEY,
      run_id text NOT NULL REFERENCES team_runs (id) ON DELETE CASCADE,
      asker_bot_id text NOT NULL,
      bot_id text NOT NULL,
      asked_in text NOT NULL,
      parent_id text REFERENCES team_requests (id) ON DELETE CASCADE,
      contact_id text NOT NULL,
      message_id text NOT NULL,
      state text NOT NULL CHECK (state IN ('open', 'answered', 'failed', 'dropped')),
      reason text,
      answer_message_id text UNIQUE,
      asked_at double precision NOT NULL,
      closed_at double precision,
      told_at double precision,
      UNIQUE (asked_in, bot_id)
    )`
  yield* sql`CREATE INDEX team_requests_run ON team_requests (run_id)`
  yield* sql`CREATE INDEX team_requests_parent ON team_requests (parent_id) WHERE parent_id IS NOT NULL`
  yield* sql`CREATE INDEX team_requests_waiting ON team_requests (asked_at) WHERE told_at IS NULL`
  // The request a turn works on, and the one whose outcome it is told: one turn for each.
  yield* sql`ALTER TABLE bot_turns ADD COLUMN request_id text, ADD COLUMN answers text`
  yield* sql`CREATE INDEX bot_turns_request ON bot_turns (request_id) WHERE request_id IS NOT NULL`
  yield* sql`CREATE UNIQUE INDEX bot_turns_answers ON bot_turns (answers) WHERE answers IS NOT NULL`
  // Only a wake with someone else's payload ran below its owner's level. A follow-up after an Approval is a wake without
  // a run: nothing says what the turn before it was.
  yield* sql`
    UPDATE bot_turns t SET origin = CASE
      WHEN t.asker_id LIKE 'x\\_%' THEN 'outside'
      WHEN t.automation_run_id IS NULL THEN 'unknown'
      WHEN t.level = 'owner' THEN 'automation'
      ELSE COALESCE((SELECT a.when_json ->> '_tag' FROM automation_runs r JOIN automations a ON a.id = r.automation_id
                     WHERE r.id = t.automation_run_id AND a.when_json ->> '_tag' IN ('event', 'webhook', 'connection')), 'unknown') END
    WHERE t.asker_id LIKE 'x\\_%' OR t.automation_run_id IS NOT NULL OR EXISTS (
      SELECT 1 FROM messages m WHERE m.id = t.trigger_message_id AND m.author_id = t.bot_id AND m.ref = 'automation-run')`
  // A turn for the owner below their level: the server before this one kept that for a stranger's words, handed on.
  yield* sql`
    UPDATE bot_turns t SET origin = 'unknown' FROM bots b
    WHERE b.id = t.bot_id AND t.asker_id = b.owner_id AND t.level <> 'owner' AND t.origin = 'person'`
  // A team run any such turn is in may have handed on its words.
  yield* sql`
    UPDATE team_runs r SET origin = 'unknown'
    WHERE EXISTS (SELECT 1 FROM bot_turns t WHERE t.team_run_id = r.id AND t.origin <> 'person')`
  yield* sql`
    UPDATE bot_turns t SET origin = 'unknown' FROM team_runs r
    WHERE r.id = t.team_run_id AND r.origin = 'unknown' AND t.origin = 'person'`
  // The outside person a turn answers: whoever asked, else whose Thread it was in or started from. Where nothing says that
  // it answered members, someone unknown.
  yield* sql`
    UPDATE bot_turns t SET contact_id = COALESCE(
      CASE WHEN t.asker_id LIKE 'x\\_%' THEN t.asker_id END,
      (SELECT r.author_id FROM messages r WHERE r.id = t.thread_root_id AND r.author_id LIKE 'x\\_%'),
      (SELECT p.author_id FROM automation_runs ar JOIN automations a ON a.id = ar.automation_id
         JOIN messages p ON p.id = ar.place_thread_root_id AND p.author_id LIKE 'x\\_%'
       WHERE ar.id = t.automation_run_id AND (t.origin = 'connection' OR a.target_json ->> '_tag' = 'in-place')),
      CASE WHEN t.origin IN ('connection', 'outside', 'unknown') THEN 'x_unknown' END)
    WHERE t.origin NOT IN ('person', 'automation')`
  yield* sql`
    UPDATE team_runs r SET contact_id = COALESCE(
      (SELECT m.author_id FROM messages m WHERE m.id = r.root_message_id AND m.author_id LIKE 'x\\_%'), 'x_unknown')
    WHERE r.origin <> 'person'`
  // One that waited for Continue: the Bots of an outside person's run don't wait for that any more.
  yield* sql`UPDATE team_runs SET state = 'done', pending = NULL WHERE contact_id IS NOT NULL AND state = 'limit'`
  // Which turns used the owner's own wasn't kept: every one that could. Wakes had the notes in their prompt.
  yield* sql`UPDATE bot_turns SET saw_private = true WHERE level = 'owner' OR automation_run_id IS NOT NULL`
  yield* sql`CREATE INDEX bot_turns_automation_run ON bot_turns (automation_run_id) WHERE automation_run_id IS NOT NULL`
  // Says from the index alone who may go on in a T3 thread, however long it is.
  yield* sql`DROP INDEX bot_turns_connector_thread`
  yield* sql`CREATE INDEX bot_turns_connector_thread ON bot_turns (connector_id, t3_thread_id) INCLUDE (origin, saw_private, moved_away, contact_id)`
  // An automation's earlier turns for one outside person.
  yield* sql`CREATE INDEX bot_turns_contact ON bot_turns (bot_id, contact_id, id DESC) WHERE contact_id IS NOT NULL`

  // A run with someone else's words keeps a scratch of its own; what such an automation has now may be theirs. One that
  // answers outside people keeps none: it would carry one person's words to the next.
  yield* sql`ALTER TABLE automations ADD COLUMN third_party_scratch text NOT NULL DEFAULT ''`
  yield* sql`
    UPDATE automations SET scratch = '',
      third_party_scratch = CASE WHEN when_json ->> '_tag' = 'connection' THEN '' ELSE scratch END
    WHERE when_json ->> '_tag' IN ('event', 'webhook', 'connection')`
})
