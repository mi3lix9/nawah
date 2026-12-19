import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Bots on people's computers (SPEC permissions §D): the recipe, where a Bot runs, and each person's runner. */
export const botRunners = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE bots ADD COLUMN soul text NOT NULL DEFAULT ''`
  yield* sql`ALTER TABLE bots ADD COLUMN instructions text NOT NULL DEFAULT ''`
  yield* sql`ALTER TABLE bots ADD COLUMN recipe_version integer NOT NULL DEFAULT 0`
  yield* sql`ALTER TABLE bots ADD COLUMN runs_on text NOT NULL DEFAULT 'owner' CHECK (runs_on IN ('owner', 'user-then-owner', 'user'))`

  yield* sql`
    CREATE TABLE bot_runners (
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      connector_id text NOT NULL REFERENCES connectors (id),
      t3_project_id text,
      t3_project_name text,
      model jsonb,
      runtime_mode text NOT NULL CHECK (runtime_mode IN ('approval-required', 'auto-accept-edits', 'auto', 'full-access')),
      created_at double precision NOT NULL,
      PRIMARY KEY (bot_id, person_id)
    )`
  // A revoked computer's runners go with it.
  yield* sql`CREATE INDEX bot_runners_connector ON bot_runners (connector_id)`

  // The computer a turn runs on, and whose it is when it isn't the owner's (null).
  yield* sql`ALTER TABLE bot_turns ADD COLUMN connector_id text`
  yield* sql`UPDATE bot_turns t SET connector_id = b.connector_id FROM bots b WHERE b.id = t.bot_id`
  yield* sql`ALTER TABLE bot_turns ALTER COLUMN connector_id SET NOT NULL`
  yield* sql`ALTER TABLE bot_turns ADD COLUMN runner_person_id text`
  // MCP finds a turn by T3 thread among the turns on the calling computer.
  yield* sql`CREATE INDEX bot_turns_connector_thread ON bot_turns (connector_id, t3_thread_id)`

  // Always-allow rules of a runner belong to that (Bot, person); null is the owner's computer.
  yield* sql`ALTER TABLE approval_rules ADD COLUMN person_id text REFERENCES people (id) ON DELETE CASCADE`

  // Who decides an approval card, so every viewer can say whom the Bot waits for.
  yield* sql`ALTER TABLE messages ADD COLUMN decider_id text`

  yield* sql`ALTER TABLE connectors ADD COLUMN capabilities jsonb NOT NULL DEFAULT '[]'::jsonb`
})
