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

  // What a turn's T3 thread holds, for who may go on in it: someone else's payload (the trigger's kind: event, webhook
  // or connection; also on what followed from it), and the Bot's notes. `quiet` shows only Approval cards in its room;
  // `approval_id` is the decision a follow-up turn goes on from.
  yield* sql`
    ALTER TABLE bot_turns ADD COLUMN third_party text, ADD COLUMN saw_notes boolean NOT NULL DEFAULT false,
      ADD COLUMN quiet boolean NOT NULL DEFAULT false, ADD COLUMN approval_id text`
  yield* sql`ALTER TABLE team_runs ADD COLUMN third_party text`
  // Only such a wake ran below its owner's level.
  yield* sql`
    UPDATE bot_turns t SET third_party = COALESCE((
      SELECT a.when_json ->> '_tag' FROM automation_runs r JOIN automations a ON a.id = r.automation_id
      WHERE r.id = t.automation_run_id), 'webhook')
    WHERE t.automation_run_id IS NOT NULL AND t.level <> 'owner'`
  // Which turns read the notes wasn't kept: every one that could.
  yield* sql`
    UPDATE bot_turns t SET saw_notes = true FROM bots b
    WHERE b.id = t.bot_id AND b.notes <> '' AND (t.level = 'owner' OR t.automation_run_id IS NOT NULL)`
})
