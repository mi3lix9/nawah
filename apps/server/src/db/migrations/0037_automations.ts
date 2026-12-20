import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Automations (specs/bot-platform/SPEC.md §3).
 * - `automations`: one row per automation. `when_json` and `target_json` are the contract's tagged unions, read as
 *   text (the client's camelCase transform must not touch `_tag`). `next_at` is when the scheduler claims it next;
 *   `silent_streak` drives a check-in's back-off; `t3_thread_id` is the one T3 thread of a `thread: "continue"` one;
 *   `last_webhook_at` rate-limits its webhook.
 * - `automation_runs`: each time one fired. `dispatched_at` is set when the scheduler handed it to the Bot entity;
 *   `due_at` is when it should have run (a run that starts late is `missed`); `notify` is what `wake_done` said;
 *   `event_key` keeps a `no-reply` event from firing twice for one Thread.
 * - `bots.initiative`, `bots.gates`, `bots.notes`: how much a Bot does unasked, its "Ask before…" gates, its memory.
 * - `messages.automation`: on a Bot reply an automation started, `{ id, name, kind }` (the chip).
 * - `bot_turns.automation_run_id`: the run a wake turn belongs to (a turn without a person's trigger message).
 * - `approvals.wake_on_decide`: an `approvals_request` that answered "pending" wakes the Bot when it is decided.
 */
export const automations = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE automations (
      id text PRIMARY KEY,
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      name text NOT NULL,
      enabled boolean NOT NULL,
      when_json jsonb NOT NULL,
      prompt text NOT NULL,
      target_json jsonb NOT NULL,
      active_hours jsonb,
      time_zone text NOT NULL,
      thread text NOT NULL CHECK (thread IN ('continue', 'fresh')),
      skip_if_nothing_new boolean NOT NULL,
      created_by text NOT NULL CHECK (created_by IN ('owner', 'bot')),
      scratch text NOT NULL DEFAULT '',
      next_at double precision,
      last_run_at double precision,
      last_outcome text,
      failures integer NOT NULL DEFAULT 0,
      silent_streak integer NOT NULL DEFAULT 0,
      webhook_secret text,
      last_webhook_at double precision,
      t3_thread_id text,
      t3_connector_id text,
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX automations_bot ON automations (bot_id, created_at)`
  yield* sql`CREATE INDEX automations_next_at ON automations (next_at) WHERE next_at IS NOT NULL AND enabled`
  yield* sql`CREATE INDEX automations_event ON automations ((when_json ->> '_tag'), (when_json ->> 'groupId')) WHERE enabled`
  yield* sql`
    CREATE TABLE automation_runs (
      id text PRIMARY KEY,
      automation_id text NOT NULL REFERENCES automations (id) ON DELETE CASCADE,
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      turn_id text,
      outcome text NOT NULL,
      reason text NOT NULL,
      payload text,
      place_conversation_id text,
      place_thread_root_id text,
      event_key text,
      late boolean NOT NULL DEFAULT false,
      notify boolean,
      message_id text,
      conversation_id text,
      summary text,
      due_at double precision NOT NULL,
      dispatched_at double precision,
      started_at double precision NOT NULL,
      ended_at double precision
    )`
  yield* sql`CREATE INDEX automation_runs_automation ON automation_runs (automation_id, started_at DESC)`
  yield* sql`CREATE INDEX automation_runs_bot ON automation_runs (bot_id, started_at DESC)`
  yield* sql`CREATE INDEX automation_runs_undispatched ON automation_runs (started_at) WHERE dispatched_at IS NULL`
  yield* sql`CREATE UNIQUE INDEX automation_runs_event_key ON automation_runs (automation_id, event_key) WHERE event_key IS NOT NULL`
  yield* sql`
    ALTER TABLE bots
      ADD COLUMN initiative text NOT NULL DEFAULT 'schedules' CHECK (initiative IN ('off', 'schedules', 'full')),
      ADD COLUMN gates jsonb NOT NULL DEFAULT '{"sendOutside":"unsure","outsideCode":"always","promise":"always","spend":"always","proactivePost":"never"}',
      ADD COLUMN notes text NOT NULL DEFAULT ''`
  yield* sql`ALTER TABLE messages ADD COLUMN automation jsonb`
  yield* sql`ALTER TABLE bot_turns ADD COLUMN automation_run_id text`
  yield* sql`ALTER TABLE approvals ADD COLUMN wake_on_decide boolean NOT NULL DEFAULT false`
})
