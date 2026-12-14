import { Effect } from "effect"
import { SqlClient } from "effect/sql"

// Times are epoch milliseconds in `double precision` (the pg driver returns bigint as BigInt).
// Ids are text: `p_` person, `b_` bot, `g_` group, ... + UUID v7 (SPEC §6).
export const init = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient

  // ---- people, auth -------------------------------------------------------
  yield* sql`
    CREATE TABLE people (
      id text PRIMARY KEY,
      handle text NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,30}$'),
      display_name text NOT NULL,
      avatar_color text NOT NULL,
      email text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      created_at double precision NOT NULL
    )`
  yield* sql`
    CREATE TABLE sessions (
      token_hash text PRIMARY KEY,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      created_at double precision NOT NULL,
      expires_at double precision NOT NULL
    )`
  yield* sql`
    CREATE TABLE ws_tickets (
      ticket_hash text PRIMARY KEY,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      expires_at double precision NOT NULL,
      used_at double precision
    )`
  // Derived presence is written by the Presence entity; custom/dnd are the person's own choice.
  yield* sql`
    CREATE TABLE person_status (
      person_id text PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
      presence text NOT NULL DEFAULT 'offline',
      dnd boolean NOT NULL DEFAULT false,
      custom jsonb
    )`

  // ---- groups -------------------------------------------------------------
  yield* sql`
    CREATE TABLE groups (
      id text PRIMARY KEY,
      name text NOT NULL,
      owner_id text NOT NULL REFERENCES people (id),
      created_at double precision NOT NULL
    )`
  yield* sql`
    CREATE TABLE sections (
      id text PRIMARY KEY,
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      name text NOT NULL,
      position double precision NOT NULL
    )`
  yield* sql`
    CREATE TABLE conversations (
      id text PRIMARY KEY,
      kind text NOT NULL CHECK (kind IN ('chat', 'group-chat', 'room', 'bot-chat')),
      room_id text,
      group_id text REFERENCES groups (id) ON DELETE CASCADE,
      bot_id text,
      title text,
      -- A chat is unique per pair of people: "<smaller id>:<larger id>". Same for a bot-chat: "<person>:<bot>".
      pair_key text UNIQUE,
      last_seq integer NOT NULL DEFAULT 0,
      last_main_seq integer NOT NULL DEFAULT 0,
      last_message_at double precision,
      created_at double precision NOT NULL
    )`
  yield* sql`
    CREATE TABLE rooms (
      id text PRIMARY KEY,
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      section_id text REFERENCES sections (id) ON DELETE SET NULL,
      conversation_id text NOT NULL UNIQUE REFERENCES conversations (id),
      name text NOT NULL,
      topic text,
      position double precision NOT NULL,
      kind text NOT NULL DEFAULT 'chat'
    )`
  yield* sql`CREATE INDEX rooms_group ON rooms (group_id, position)`
  yield* sql`
    CREATE TABLE group_members (
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      member_id text NOT NULL,
      role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
      joined_at double precision NOT NULL,
      PRIMARY KEY (group_id, member_id)
    )`
  yield* sql`CREATE INDEX group_members_member ON group_members (member_id)`
  yield* sql`
    CREATE TABLE invites (
      code text PRIMARY KEY,
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      created_by text NOT NULL REFERENCES people (id),
      expires_at double precision NOT NULL,
      max_uses integer,
      uses integer NOT NULL DEFAULT 0
    )`

  // ---- conversations, messages -------------------------------------------
  yield* sql`
    CREATE TABLE participants (
      conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      member_id text NOT NULL,
      last_read_seq integer NOT NULL DEFAULT 0,
      -- seq of the latest message that mentions this member; "@" marker while > last_read_seq
      last_mention_seq integer NOT NULL DEFAULT 0,
      muted_until double precision,
      PRIMARY KEY (conversation_id, member_id)
    )`
  yield* sql`CREATE INDEX participants_member ON participants (member_id)`
  yield* sql`
    CREATE TABLE messages (
      id text PRIMARY KEY,
      conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      seq integer NOT NULL,
      author_id text NOT NULL,
      kind text NOT NULL DEFAULT 'text',
      body text NOT NULL,
      thread_root_id text REFERENCES messages (id) ON DELETE CASCADE,
      also_sent_to_room boolean NOT NULL DEFAULT false,
      mentions jsonb NOT NULL DEFAULT '[]',
      reply_count integer NOT NULL DEFAULT 0,
      last_reply_at double precision,
      bot_turn_id text,
      ref text,
      streaming boolean NOT NULL DEFAULT false,
      client_id text,
      edited_at double precision,
      deleted_at double precision,
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE UNIQUE INDEX messages_conversation_seq ON messages (conversation_id, seq)`
  yield* sql`CREATE INDEX messages_thread ON messages (thread_root_id, seq) WHERE thread_root_id IS NOT NULL`
  // Idempotent send: one message per (conversation, author, clientId).
  yield* sql`
    CREATE UNIQUE INDEX messages_client ON messages (conversation_id, author_id, client_id)
    WHERE client_id IS NOT NULL`
  yield* sql`
    CREATE TABLE reactions (
      message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      member_id text NOT NULL,
      emoji text NOT NULL,
      created_at double precision NOT NULL,
      PRIMARY KEY (message_id, emoji, member_id)
    )`
  yield* sql`
    CREATE TABLE inbox_items (
      id text PRIMARY KEY,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('mention', 'reply', 'approval', 'invite')),
      actor_id text NOT NULL,
      conversation_id text,
      message_id text,
      approval_id text,
      group_id text,
      preview text NOT NULL,
      created_at double precision NOT NULL,
      read_at double precision
    )`
  yield* sql`
    CREATE INDEX inbox_unread ON inbox_items (person_id, created_at DESC) WHERE read_at IS NULL`
  yield* sql`CREATE INDEX inbox_person ON inbox_items (person_id, created_at DESC)`

  // ---- connectors and Bots (filled by round 2) ---------------------------
  yield* sql`
    CREATE TABLE connectors (
      id text PRIMARY KEY,
      owner_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      name text NOT NULL,
      t3_version text NOT NULL DEFAULT '',
      token_hash text NOT NULL UNIQUE,
      last_seen_at double precision,
      revoked_at double precision,
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX connectors_owner ON connectors (owner_id)`
  yield* sql`
    CREATE TABLE connector_links (
      code_hash text PRIMARY KEY,
      owner_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      expires_at double precision NOT NULL,
      used_at double precision,
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX connector_links_owner ON connector_links (owner_id, created_at DESC)`
  yield* sql`
    CREATE TABLE bots (
      id text PRIMARY KEY,
      owner_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      handle text NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,30}$'),
      display_name text NOT NULL,
      connector_id text NOT NULL REFERENCES connectors (id),
      t3_project_id text NOT NULL,
      t3_project_name text NOT NULL,
      reply_in text NOT NULL CHECK (reply_in IN ('mention', 'mention-or-reply')),
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX bots_owner ON bots (owner_id)`
  yield* sql`
    CREATE TABLE bot_status (
      bot_id text PRIMARY KEY REFERENCES bots (id) ON DELETE CASCADE,
      state text NOT NULL DEFAULT 'off' CHECK (state IN ('idle', 'working', 'needs-you', 'off')),
      detail text
    )`
  yield* sql`
    CREATE TABLE bot_turns (
      id text PRIMARY KEY,
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      trigger_message_id text NOT NULL,
      reply_message_id text,
      t3_thread_id text,
      state text NOT NULL,
      started_at double precision NOT NULL,
      ended_at double precision
    )`
  yield* sql`CREATE INDEX bot_turns_bot_state ON bot_turns (bot_id, state)`
  yield* sql`
    CREATE TABLE approvals (
      id text PRIMARY KEY,
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      turn_id text NOT NULL REFERENCES bot_turns (id) ON DELETE CASCADE,
      conversation_id text NOT NULL,
      t3_request_id text NOT NULL,
      tool text NOT NULL,
      summary text NOT NULL,
      detail text,
      state text NOT NULL CHECK (state IN ('pending', 'allowed', 'denied', 'expired')),
      decided_by text,
      decided_at double precision,
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX approvals_bot_state ON approvals (bot_id, state)`
  yield* sql`
    CREATE TABLE approval_rules (
      id text PRIMARY KEY,
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      tool text NOT NULL,
      pattern text,
      created_by text NOT NULL REFERENCES people (id),
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX approval_rules_bot ON approval_rules (bot_id)`
})
