import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * - `chat_levels`: how much a chat, Group or Room (by its conversation) tells one person (`NotifyLevel`). A missing row
 *   is `all`, or for a Room its Group's level. Shaped like `chat_mutes`.
 * - `thread_mutes`: one thread muted for one person until `muted_until`. A missing or past row is not muted.
 * - `people.invite_code`: the code of my personal invite link; null until I ask for it.
 */
export const levelsAndInvites = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE chat_levels (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      conversation_id text REFERENCES conversations (id) ON DELETE CASCADE,
      group_id text REFERENCES groups (id) ON DELETE CASCADE,
      level text NOT NULL CHECK (level IN ('all', 'mentions', 'nothing')),
      CHECK ((conversation_id IS NULL) <> (group_id IS NULL)),
      UNIQUE (person_id, conversation_id),
      UNIQUE (person_id, group_id)
    )`
  // The root comes first: deleting a message looks for its rows here (the foreign key).
  yield* sql`
    CREATE TABLE thread_mutes (
      root_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      muted_until double precision NOT NULL,
      PRIMARY KEY (root_id, person_id)
    )`
  yield* sql`ALTER TABLE people ADD COLUMN invite_code text UNIQUE`
})
