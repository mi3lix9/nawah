import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Bot access (SPEC permissions §C): grants, requests to the owner, caps by level, pause, and who may open a Bot Chat. */
export const botAccess = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE bot_grants (
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      subject_kind text NOT NULL CHECK (subject_kind IN ('person', 'group')),
      subject_id text NOT NULL,
      level text NOT NULL CHECK (level IN ('trusted', 'user', 'blocked')),
      "by" text NOT NULL,
      created_at double precision NOT NULL,
      PRIMARY KEY (bot_id, subject_kind, subject_id)
    )`
  // A person's grants, and the Groups they are in, are looked up by subject.
  yield* sql`CREATE INDEX bot_grants_subject ON bot_grants (subject_kind, subject_id)`
  yield* sql`
    CREATE TABLE bot_requests (
      id text PRIMARY KEY,
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      trigger_message_id text NOT NULL,
      state text NOT NULL CHECK (state IN ('open', 'allowed', 'always', 'declined', 'expired')),
      created_at double precision NOT NULL,
      decided_at double precision
    )`
  // At most one open request per (Bot, person).
  yield* sql`CREATE UNIQUE INDEX bot_requests_open ON bot_requests (bot_id, person_id) WHERE state = 'open'`
  yield* sql`CREATE INDEX bot_requests_bot ON bot_requests (bot_id, created_at DESC)`

  yield* sql`ALTER TABLE bots ADD COLUMN use_access text NOT NULL DEFAULT 'members' CHECK (use_access IN ('owner', 'granted', 'members'))`
  yield* sql`ALTER TABLE bots ADD COLUMN chat_access text NOT NULL DEFAULT 'owner' CHECK (chat_access IN ('owner', 'granted', 'everyone'))`
  // The defaults as they were when this shipped (frozen here on purpose); `Bot.levelCaps` decodes the same.
  yield* sql`ALTER TABLE bots ADD COLUMN level_caps jsonb NOT NULL DEFAULT '{"trusted":{"runtimeMode":null,"tools":["read","send","threads","content"],"turnsPerHour":60},"user":{"runtimeMode":"approval-required","tools":["read","send"],"turnsPerHour":10}}'::jsonb`
  yield* sql`ALTER TABLE bots ADD COLUMN paused boolean NOT NULL DEFAULT false`
  yield* sql`ALTER TABLE bots DROP CONSTRAINT bots_guest_access_check`
  yield* sql`ALTER TABLE bots ADD CONSTRAINT bots_guest_access_check CHECK (guest_access IN ('off', 'contacts', 'groups', 'everyone'))`

  // The level a turn runs at, kept with the turn: a grant removed later doesn't change a turn already queued.
  yield* sql`ALTER TABLE bot_turns ADD COLUMN level text NOT NULL DEFAULT 'owner' CHECK (level IN ('owner', 'trusted', 'user'))`
  // The people a turn counts against: `turnsPerHour` and Activity read the trigger's author without a join.
  yield* sql`ALTER TABLE bot_turns ADD COLUMN asker_id text`
  // Turns that haven't finished keep running at the level their asker has: someone else's are `user`, not `owner`.
  yield* sql`
    UPDATE bot_turns t SET asker_id = m.author_id,
      level = CASE WHEN t.state IN ('queued', 'starting', 'running', 'awaiting-approval') AND m.author_id <> b.owner_id
                   THEN 'user' ELSE t.level END
    FROM messages m, bots b WHERE m.id = t.trigger_message_id AND b.id = t.bot_id`
  yield* sql`CREATE INDEX bot_turns_asker ON bot_turns (bot_id, asker_id, started_at DESC)`

  yield* sql`ALTER TABLE inbox_items ADD COLUMN request_id text`
  yield* sql`ALTER TABLE inbox_items DROP CONSTRAINT inbox_items_kind_check`
  yield* sql`ALTER TABLE inbox_items ADD CONSTRAINT inbox_items_kind_check CHECK (kind IN ('mention', 'reply', 'approval', 'invite', 'bot-request'))`
})
