import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Push notifications and what passes a mute (specs/bot-summaries/PUSH.md).
 * - `push_devices`: one app or browser. It goes with its session, so signing out, revoking a session and removing a
 *   person all delete it. `address` is the web push endpoint or the Firebase token.
 * - `push_settings`: missing means the defaults (on, text shown).
 * - `push_events`: a message or an approval to tell people about, written in the transaction that made it.
 * - `push_deliveries`: one notification waiting for one device. `tag` is the chat (`a:<id>`: the approval), so several
 *   messages of one chat are one row: `message_ids`, of which sending picks one. `message_id` and `body` are a
 *   reading's finding. `rev` counts what joined the row, `sending` is true while a worker has it.
 * - `messages.finished_at`, `participants.read_at`, `thread_reads.read_at`: tell a Bot reply that was read from one
 *   that was only on screen, still empty, when the read mark passed it. Null: from before, or never a streamed reply.
 * - `mute_exceptions`: what still notifies in a muted chat; kept when the mute ends. Shaped like `chat_mutes`.
 */
export const push = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE push_devices (
      id text PRIMARY KEY,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      session_id text NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('web', 'android')),
      address text NOT NULL,
      address_hash text NOT NULL UNIQUE,
      p256dh text,
      auth text,
      created_at double precision NOT NULL,
      CHECK (kind <> 'web' OR (p256dh IS NOT NULL AND auth IS NOT NULL))
    )`
  yield* sql`CREATE INDEX push_devices_person ON push_devices (person_id, created_at)`
  yield* sql`CREATE INDEX push_devices_session ON push_devices (session_id)`
  yield* sql`
    CREATE TABLE push_settings (
      person_id text PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
      enabled boolean NOT NULL,
      hide_text boolean NOT NULL
    )`
  yield* sql`
    CREATE TABLE push_events (
      id text PRIMARY KEY,
      message_id text REFERENCES messages (id) ON DELETE CASCADE,
      inbox_item_id text REFERENCES inbox_items (id) ON DELETE CASCADE,
      attempts integer NOT NULL DEFAULT 0,
      due_at double precision NOT NULL,
      created_at double precision NOT NULL,
      CHECK ((message_id IS NULL) <> (inbox_item_id IS NULL))
    )`
  yield* sql`CREATE INDEX push_events_due ON push_events (due_at)`
  // Deleting messages looks for them here, one by one (the foreign key).
  yield* sql`CREATE INDEX push_events_message ON push_events (message_id) WHERE message_id IS NOT NULL`
  yield* sql`
    CREATE TABLE push_deliveries (
      device_id text NOT NULL REFERENCES push_devices (id) ON DELETE CASCADE,
      tag text NOT NULL,
      message_id text REFERENCES messages (id) ON DELETE SET NULL,
      inbox_item_id text REFERENCES inbox_items (id) ON DELETE CASCADE,
      reason text NOT NULL CHECK (reason IN ('message', 'mention', 'reply', 'about-me', 'words', 'approval')),
      body text,
      message_ids text[] NOT NULL,
      rev integer NOT NULL DEFAULT 1,
      attempts integer NOT NULL DEFAULT 0,
      sending boolean NOT NULL DEFAULT false,
      due_at double precision NOT NULL,
      created_at double precision NOT NULL,
      PRIMARY KEY (device_id, tag),
      CHECK ((reason = 'approval') = (inbox_item_id IS NOT NULL))
    )`
  yield* sql`CREATE INDEX push_deliveries_due ON push_deliveries (due_at)`
  yield* sql`CREATE INDEX push_deliveries_message ON push_deliveries (message_id) WHERE message_id IS NOT NULL`
  yield* sql`ALTER TABLE messages ADD COLUMN finished_at double precision`
  yield* sql`ALTER TABLE participants ADD COLUMN read_at double precision`
  yield* sql`ALTER TABLE thread_reads ADD COLUMN read_at double precision`
  yield* sql`
    CREATE TABLE mute_exceptions (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      conversation_id text REFERENCES conversations (id) ON DELETE CASCADE,
      group_id text REFERENCES groups (id) ON DELETE CASCADE,
      mentions boolean NOT NULL,
      about_me boolean NOT NULL,
      words text NOT NULL,
      CHECK ((conversation_id IS NULL) <> (group_id IS NULL)),
      UNIQUE (person_id, conversation_id),
      UNIQUE (person_id, group_id)
    )`
})
