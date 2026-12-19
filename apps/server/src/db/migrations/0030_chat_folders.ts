import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Chat folders, pins and mute (after Telegram), all per account.
 * - `chat_folders`: my folders in bar order. `types` is {contacts, nonContacts, groups, bots}; `include`, `exclude`
 *   and `pinned` are arrays of ChatRef ({_tag: "Conversation" | "Group", id}).
 * - `people.pinned_chats`: my pins in All chats, top first.
 * - `chat_mutes`: a chat or a whole Group muted for one person until `muted_until` (millis). A missing or past row
 *   means not muted. Exactly one of `conversation_id` and `group_id` is set.
 */
export const chatFolders = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE chat_folders (
      id text PRIMARY KEY,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      position integer NOT NULL,
      name text NOT NULL,
      emoji text,
      types jsonb NOT NULL,
      include jsonb NOT NULL DEFAULT '[]',
      exclude jsonb NOT NULL DEFAULT '[]',
      pinned jsonb NOT NULL DEFAULT '[]',
      exclude_read boolean NOT NULL DEFAULT false,
      exclude_muted boolean NOT NULL DEFAULT false,
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX chat_folders_person_position ON chat_folders (person_id, position)`
  yield* sql`ALTER TABLE people ADD COLUMN pinned_chats jsonb NOT NULL DEFAULT '[]'`
  yield* sql`
    CREATE TABLE chat_mutes (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      conversation_id text REFERENCES conversations (id) ON DELETE CASCADE,
      group_id text REFERENCES groups (id) ON DELETE CASCADE,
      muted_until double precision NOT NULL,
      CHECK ((conversation_id IS NULL) <> (group_id IS NULL)),
      UNIQUE (person_id, conversation_id),
      UNIQUE (person_id, group_id)
    )`
})
