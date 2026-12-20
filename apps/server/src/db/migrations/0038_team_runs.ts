import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Bot teams (specs/bot-platform/SPEC.md §4).
 * - `bots.role`, `bots.ask_access`, `bots.team_limits`: what other Bots read about it, who may wake it, and the
 *   limits of a run it starts.
 * - `team_runs`: one chain of Bot-to-Bot handoffs in a Thread. `starter_level` is the level every step runs at (never
 *   above it); `limits` are the first Bot's `teamLimits` at the start; `pair_floor` is the step from which ping-pong is
 *   counted again (moved by Continue); `pending` is the handoff a limit held back, run again by Continue.
 * - `team_steps`: the Bot turns of a run in order. A step is reserved (`turn_id` null) when the handoff is accepted and
 *   gets its turn once the Bot queued it; state, reply and end come from `bot_turns`.
 * - `messages.asked_by`: the Bot whose @mention woke this reply. `bot_turns.team_run_id`: the run a turn is a step of.
 */
export const teamRuns = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE bots ADD COLUMN role text NOT NULL DEFAULT ''`
  yield* sql`ALTER TABLE bots ADD COLUMN ask_access text NOT NULL DEFAULT 'mine' CHECK (ask_access IN ('none', 'mine', 'group'))`
  yield* sql`ALTER TABLE bots ADD COLUMN team_limits jsonb NOT NULL DEFAULT '{"steps":12,"botsPerMessage":3,"pingPong":3}'::jsonb`
  yield* sql`ALTER TABLE messages ADD COLUMN asked_by text`
  yield* sql`
    CREATE TABLE team_runs (
      id text PRIMARY KEY,
      conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      root_message_id text NOT NULL,
      starter_id text NOT NULL,
      starter_level text NOT NULL CHECK (starter_level IN ('owner', 'trusted', 'user')),
      first_bot_id text NOT NULL,
      state text NOT NULL CHECK (state IN ('running', 'done', 'stopped', 'limit')),
      limits jsonb NOT NULL,
      max_steps integer NOT NULL,
      pair_floor integer NOT NULL DEFAULT 0,
      pending jsonb,
      started_at double precision NOT NULL,
      ended_at double precision
    )`
  yield* sql`CREATE INDEX team_runs_thread ON team_runs (conversation_id, root_message_id, started_at DESC)`
  yield* sql`
    CREATE TABLE team_steps (
      run_id text NOT NULL REFERENCES team_runs (id) ON DELETE CASCADE,
      position integer NOT NULL,
      bot_id text NOT NULL,
      turn_id text,
      asked_by text,
      started_at double precision NOT NULL,
      PRIMARY KEY (run_id, position)
    )`
  yield* sql`CREATE INDEX team_steps_turn ON team_steps (turn_id)`
  yield* sql`ALTER TABLE bot_turns ADD COLUMN team_run_id text`
  yield* sql`CREATE INDEX bot_turns_team_run ON bot_turns (team_run_id) WHERE team_run_id IS NOT NULL`
})
