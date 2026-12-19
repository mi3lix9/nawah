import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Room kinds (chat, announcements, forum): the kind is checked, a forum room keeps its tags, a Post its tag ids. */
export const roomKinds = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE rooms ADD CONSTRAINT rooms_kind_check CHECK (kind IN ('chat', 'announcements', 'forum'))`
  yield* sql`ALTER TABLE rooms ADD COLUMN tags jsonb NOT NULL DEFAULT '[]'`
  yield* sql`ALTER TABLE messages ADD COLUMN tags text[] NOT NULL DEFAULT '{}'`
})
