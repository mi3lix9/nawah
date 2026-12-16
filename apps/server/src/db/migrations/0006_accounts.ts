import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * People and Bots share one accounts table: a handle is unique across both by index, not by a check
 * two racing requests can both pass. `people` and `bots` keep only what is theirs.
 */
export const accounts = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE accounts (
      id text PRIMARY KEY,
      kind text NOT NULL CHECK (kind IN ('person', 'bot')),
      handle text NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,30}$'),
      display_name text NOT NULL,
      avatar_color text
    )`
  yield* sql`
    INSERT INTO accounts (id, kind, handle, display_name, avatar_color)
    SELECT id, 'person', handle, display_name, avatar_color FROM people`
  // A Bot that won a race against a person for the same handle gets a suffix from its id: the person keeps it.
  yield* sql`
    INSERT INTO accounts (id, kind, handle, display_name)
    SELECT b.id, 'bot',
           CASE WHEN EXISTS (SELECT 1 FROM people p WHERE p.handle = b.handle)
                THEN left(b.handle, 25) || '_' || right(b.id, 4) ELSE b.handle END,
           b.display_name
    FROM bots b`
  for (const t of ["people", "bots"]) {
    yield* sql.unsafe(`ALTER TABLE ${t} ADD FOREIGN KEY (id) REFERENCES accounts (id) ON DELETE CASCADE`)
    yield* sql.unsafe(`ALTER TABLE ${t} DROP COLUMN handle, DROP COLUMN display_name`)
  }
  yield* sql`ALTER TABLE people DROP COLUMN avatar_color`
  // Member ids now point at a real account. Message authors and Inbox actors don't: a deleted Bot's old
  // messages stay in the room.
  for (const t of ["participants", "group_members", "reactions"])
    yield* sql.unsafe(`ALTER TABLE ${t} ADD FOREIGN KEY (member_id) REFERENCES accounts (id) ON DELETE CASCADE`)
})
