import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * A Bot's permission mode and model; questions the agent asked, and the answers given.
 * Bots that already exist keep asking for everything ('approval-required', as every turn ran before);
 * only new Bots default to 'auto'. The owner can change it in Bot settings.
 */
export const botModeQuestions = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE bots ADD COLUMN runtime_mode text NOT NULL DEFAULT 'approval-required', ADD COLUMN model jsonb`
  yield* sql`ALTER TABLE bots ALTER COLUMN runtime_mode SET DEFAULT 'auto'`
  yield* sql`ALTER TABLE approvals ADD COLUMN questions jsonb, ADD COLUMN answers jsonb`
})
