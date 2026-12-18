import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Rich messages (specs/rich-messages/SPEC.md, PR 1): uploaded media, a message's content, poll votes and to-do marks. */
export const richContent = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE media (
      id text PRIMARY KEY,
      uploader_id text NOT NULL,
      kind text NOT NULL CHECK (kind IN ('image', 'video', 'audio', 'voice', 'file')),
      content_type text NOT NULL,
      name text NOT NULL,
      size integer NOT NULL,
      width integer,
      height integer,
      duration_ms integer,
      waveform jsonb,
      storage_key text NOT NULL,
      -- A remote image kept by the proxy: one row per URL, refetched after 24 h.
      source_url_hash text UNIQUE,
      fetched_at double precision,
      created_at double precision NOT NULL
    )`
  // The sent form of the content (`NewContent`, uploads by id); the poll's close time lives next to it.
  yield* sql`ALTER TABLE messages ADD COLUMN content jsonb, ADD COLUMN poll_closed_at double precision`
  // Who may fetch a media file: its uploader, or a participant of the conversation of an undeleted message using it.
  yield* sql`
    CREATE TABLE message_media (
      message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      media_id text NOT NULL REFERENCES media (id),
      PRIMARY KEY (message_id, media_id)
    )`
  yield* sql`CREATE INDEX message_media_media ON message_media (media_id)`
  yield* sql`
    CREATE TABLE poll_votes (
      message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      option_id text NOT NULL,
      member_id text NOT NULL,
      PRIMARY KEY (message_id, option_id, member_id)
    )`
  yield* sql`
    CREATE TABLE todo_marks (
      message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      item_id text NOT NULL,
      member_id text NOT NULL,
      at double precision NOT NULL,
      PRIMARY KEY (message_id, item_id)
    )`
  // `media.ticket`: tied to the session, so signing out takes its tickets with it.
  yield* sql`
    CREATE TABLE media_tickets (
      ticket_hash text PRIMARY KEY,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      session_id text NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
      expires_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX media_tickets_expires ON media_tickets (expires_at)`
})
