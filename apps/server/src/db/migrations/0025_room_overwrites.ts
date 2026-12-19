import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Overwrites on Sections and rooms, and bans (SPEC permissions §A). An overwrite's scope is a Section or a room, so
 * `scope_id` has no foreign key: deleting a Section, room or role removes its overwrites in the service.
 */
export const roomOverwrites = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE group_overwrites (
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      scope_kind text NOT NULL CHECK (scope_kind IN ('section', 'room')),
      scope_id text NOT NULL,
      target_kind text NOT NULL CHECK (target_kind IN ('role', 'member')),
      target_id text NOT NULL,
      allow bigint NOT NULL DEFAULT 0,
      deny bigint NOT NULL DEFAULT 0,
      PRIMARY KEY (scope_kind, scope_id, target_kind, target_id)
    )`
  yield* sql`CREATE INDEX group_overwrites_group ON group_overwrites (group_id)`
  yield* sql`
    CREATE TABLE group_bans (
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      member_id text NOT NULL,
      by text NOT NULL,
      reason text,
      created_at double precision NOT NULL,
      PRIMARY KEY (group_id, member_id)
    )`
  yield* sql`CREATE INDEX group_bans_recent ON group_bans (group_id, created_at DESC)`
})
