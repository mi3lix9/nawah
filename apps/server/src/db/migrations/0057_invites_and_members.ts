import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * - `invites.stopped_at`: an invite link that was stopped (`groups.stopInvite`) keeps its row, so its page can say so.
 * - `group_members.added_by`: who put this member into the Group; null: they came by themselves (made the Group, a link,
 *   a workspace's sign-up), or before this was kept. No foreign key: were it emptied with the account of whoever added
 *   them, they would seem to have come by themselves.
 * - `group_leavers`: people who left a Group by themselves. Nobody adds them back; joining by a link takes the row away.
 */
export const invitesAndMembers = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE invites ADD COLUMN stopped_at double precision`
  yield* sql`CREATE INDEX invites_group ON invites (group_id, expires_at DESC, code DESC)`
  yield* sql`ALTER TABLE group_members ADD COLUMN added_by text`
  yield* sql`
    CREATE TABLE group_leavers (
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      left_at double precision NOT NULL,
      PRIMARY KEY (group_id, person_id)
    )`
})
