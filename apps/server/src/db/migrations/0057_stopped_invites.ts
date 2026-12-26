import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** An invite link that was stopped (`groups.stopInvite`) keeps its row, so its page can say so. */
export const stoppedInvites = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE invites ADD COLUMN stopped_at double precision`
  yield* sql`CREATE INDEX invites_group ON invites (group_id, expires_at DESC, code DESC)`
})
