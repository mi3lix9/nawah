import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Connections and outside people (specs/bot-platform/SPEC.md §6).
 * - `connections`: an outside service plugged into one Group Room. `hook_key` is the random part of its inbound URLs;
 *   `secret` is the provider's token (Telegram's bot token). Neither is ever sent to a client. `poll_offset` is the
 *   next Telegram update id.
 * - `outside_contacts`: an outside person (`x_…`), one per Connection and `external_id` (the email address, the
 *   Telegram chat id, the webhook's `from`, a web visitor's token hash). `address` is what members see.
 * - `outside_threads`: which Thread a key of the outside service lands in. Several keys may name one Thread (an
 *   email's Message-IDs, both ways, so a reply to any of them finds it).
 * - `outside_deliveries`: each reply that went out, and when (webhook and web chat replies are fetched by time).
 * - `email_outbox`: every email reply, sent (`provider_id`) or only stored when the server has no email provider.
 * - `messages.visibility` ('all' | 'internal'), `messages.via` (the Connection kind it came in or went out through),
 *   `messages.thread_owner` (on a Thread root: who handles it).
 */
export const connections = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE connections (
      id text PRIMARY KEY,
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      room_id text NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('webhook', 'email', 'telegram', 'web-chat')),
      name text NOT NULL,
      enabled boolean NOT NULL DEFAULT true,
      hook_key text NOT NULL,
      secret text,
      from_address text,
      handle text,
      last_error text,
      poll_offset bigint NOT NULL DEFAULT 0,
      created_by text NOT NULL,
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX connections_group ON connections (group_id, created_at)`
  yield* sql`CREATE INDEX connections_room ON connections (room_id)`
  yield* sql`
    CREATE TABLE outside_contacts (
      id text PRIMARY KEY,
      connection_id text NOT NULL REFERENCES connections (id) ON DELETE CASCADE,
      external_id text NOT NULL,
      address text NOT NULL,
      name text NOT NULL,
      created_at double precision NOT NULL,
      UNIQUE (connection_id, external_id)
    )`
  yield* sql`
    CREATE TABLE outside_threads (
      connection_id text NOT NULL REFERENCES connections (id) ON DELETE CASCADE,
      thread_key text NOT NULL,
      contact_id text NOT NULL REFERENCES outside_contacts (id) ON DELETE CASCADE,
      root_message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      created_at double precision NOT NULL,
      PRIMARY KEY (connection_id, thread_key)
    )`
  yield* sql`CREATE INDEX outside_threads_root ON outside_threads (root_message_id, created_at)`
  yield* sql`
    CREATE TABLE outside_deliveries (
      message_id text PRIMARY KEY REFERENCES messages (id) ON DELETE CASCADE,
      connection_id text NOT NULL REFERENCES connections (id) ON DELETE CASCADE,
      contact_id text NOT NULL REFERENCES outside_contacts (id) ON DELETE CASCADE,
      delivered_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX outside_deliveries_connection ON outside_deliveries (connection_id, delivered_at)`
  yield* sql`
    CREATE TABLE email_outbox (
      id text PRIMARY KEY,
      connection_id text NOT NULL REFERENCES connections (id) ON DELETE CASCADE,
      message_id text NOT NULL,
      to_address text NOT NULL,
      from_address text NOT NULL,
      subject text NOT NULL,
      body text NOT NULL,
      header_message_id text NOT NULL,
      in_reply_to text,
      refs text,
      provider_id text,
      created_at double precision NOT NULL
    )`
  yield* sql`
    ALTER TABLE messages
      ADD COLUMN visibility text NOT NULL DEFAULT 'all' CHECK (visibility IN ('all', 'internal')),
      ADD COLUMN via text,
      ADD COLUMN thread_owner text`
})
