import { DELETED_NAME } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Columns that name a person without a foreign key to `people`; `x_`, `b_` and `ch_` ids are let through. */
const NAMED = [
  ["messages", "author_id"],
  ["groups", "owner_id"],
  ["bots", "owner_id"],
  ["connectors", "owner_id"],
  ["participants", "member_id"],
  ["group_members", "member_id"],
  ["channel_members", "member_id"],
  ["reactions", "member_id"],
  ["poll_votes", "member_id"],
  ["todo_marks", "member_id"],
  ["thread_reads", "member_id"],
  ["thread_subscriptions", "member_id"],
  ["group_bans", "member_id"],
  ["message_pins", "pinned_by"],
  ["media", "uploader_id"],
  ["bot_grants", "subject_id"],
  ["group_overwrites", "target_id"],
] as const

/**
 * Deleting an account (specs/account-deletion/SPEC.md).
 * - `accounts.deleted_at`: the empty shell that stays, so messages still have an author. The check keeps it empty: a
 *   rename or a photo that was on its way fails instead of filling it again.
 * - `people` goes at once and takes most tables along. What has to be taken apart first (Groups, Bots, computers) hangs on
 *   the shell meanwhile, so these three point at `accounts` now.
 * - `account_deletions`: accounts whose erasing isn't done. The old name and @handle are kept only until then, to find
 *   them in what others wrote.
 * - `messages.forwarded_person`: whose name `forwarded_name` is. Never sent to anyone.
 * - `messages_link`: whether anybody else's message still has a link. A hash, as an address can be too long for a tree.
 * - The triggers: a request that was still running when the account went can't write for it any more. They wait for the
 *   deletion, as a foreign key would.
 */
export const accountDeletion = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE accounts ALTER COLUMN handle DROP NOT NULL, ADD COLUMN deleted_at double precision`
  yield* sql.unsafe(`
    ALTER TABLE accounts ADD CONSTRAINT accounts_shell CHECK (CASE WHEN deleted_at IS NULL THEN handle IS NOT NULL
      ELSE kind = 'person' AND handle IS NULL AND display_name = '${DELETED_NAME}' AND avatar_color IS NULL
        AND photo_updated_at IS NULL END)`)
  for (const table of ["groups", "bots", "connectors"])
    yield* sql.unsafe(`
      ALTER TABLE ${table} DROP CONSTRAINT ${table}_owner_id_fkey,
        ADD CONSTRAINT ${table}_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES accounts (id)`)
  yield* sql`
    CREATE TABLE account_deletions (
      person_id text PRIMARY KEY REFERENCES accounts (id),
      handle text NOT NULL,
      display_name text NOT NULL,
      requested_at double precision NOT NULL
    )`
  yield* sql`ALTER TABLE messages ADD COLUMN forwarded_person text`
  yield* sql`CREATE INDEX messages_link ON messages USING hash (link_url) WHERE link_url IS NOT NULL`

  for (const column of new Set(NAMED.map(([, c]) => c)))
    yield* sql.unsafe(`
      CREATE FUNCTION nawah_person_there_${column}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM 1 FROM people WHERE id = NEW.${column} FOR KEY SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION '% names a person who is gone', TG_TABLE_NAME USING ERRCODE = 'foreign_key_violation';
        END IF;
        RETURN NEW;
      END $$`)
  for (const [table, column] of NAMED)
    yield* sql.unsafe(`
      CREATE TRIGGER ${table}_person_there BEFORE INSERT OR UPDATE OF ${column} ON ${table}
      FOR EACH ROW WHEN (left(NEW.${column}, 2) = 'p_') EXECUTE FUNCTION nawah_person_there_${column}()`)
  // A forward of a message whose author goes at that moment arrives without the name.
  yield* sql`
    CREATE FUNCTION nawah_forward_origin() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM 1 FROM people WHERE id = COALESCE(NEW.forwarded_from, NEW.forwarded_person) FOR KEY SHARE;
      IF NOT FOUND THEN
        NEW.forwarded_from := NULL; NEW.forwarded_name := NULL; NEW.forwarded_person := NULL;
      END IF;
      RETURN NEW;
    END $$`
  yield* sql`
    CREATE TRIGGER messages_forward_origin BEFORE INSERT ON messages
    FOR EACH ROW WHEN (left(COALESCE(NEW.forwarded_from, NEW.forwarded_person), 2) = 'p_')
    EXECUTE FUNCTION nawah_forward_origin()`
})
