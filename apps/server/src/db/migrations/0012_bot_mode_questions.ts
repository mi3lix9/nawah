import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** A Bot's permission mode and model; questions the agent asked, and the answers given. Existing Bots become 'auto'. */
export const botModeQuestions = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE bots ADD COLUMN runtime_mode text NOT NULL DEFAULT 'auto', ADD COLUMN model jsonb`
  yield* sql`ALTER TABLE approvals ADD COLUMN questions jsonb, ADD COLUMN answers jsonb`
})
