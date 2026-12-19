import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Group notices (joins, leaves, removals, roles, Group changes): where joins go and who sees who removed someone.
 * `join_room_id` null is the Group's first room; a deleted room falls back to it.
 */
export const groupNotices = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE groups ADD COLUMN join_room_id text REFERENCES rooms (id) ON DELETE SET NULL`
  yield* sql`ALTER TABLE groups ADD COLUMN join_off boolean NOT NULL DEFAULT false`
  yield* sql`ALTER TABLE groups ADD COLUMN show_remover text NOT NULL DEFAULT 'admins' CHECK (show_remover IN ('everyone', 'admins', 'none'))`
})
