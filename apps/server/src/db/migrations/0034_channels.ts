import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Channels (SPEC §6).
 * - `channels`: one per channel; its posts are root messages of `conversation_id` (kind 'channel'), comments are
 *   thread replies. A post's topic is the single id in `messages.tags`.
 * - `channel_members`: subscribers and admins (person or Bot). Each also has a `participants` row in the channel's
 *   conversation (read marks, thread following); readers through a link or a public preview have a participants row
 *   only, never a row here.
 * - `channel_links`: a channel shown as a read-only room in a Group.
 * - `feed_prefs`: my Feed settings, per account.
 * A handle is unique across people, Bots and channels: triggers on `accounts` and `channels` refuse a clash with the
 * same unique violation the plain index gives, so existing handle checks keep working.
 */
export const channels = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE channels (
      id text PRIMARY KEY,
      conversation_id text NOT NULL UNIQUE REFERENCES conversations (id) ON DELETE CASCADE,
      name text NOT NULL,
      handle text UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,30}$'),
      about text,
      photo_updated_at double precision,
      visibility text NOT NULL CHECK (visibility IN ('public', 'private')),
      sign_posts boolean NOT NULL DEFAULT false,
      comments boolean NOT NULL DEFAULT true,
      topics jsonb NOT NULL DEFAULT '[]',
      invite_code text UNIQUE,
      created_at double precision NOT NULL,
      CHECK (visibility = 'private' OR handle IS NOT NULL)
    )`
  yield* sql`
    CREATE TABLE channel_members (
      channel_id text NOT NULL REFERENCES channels (id) ON DELETE CASCADE,
      member_id text NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
      role text NOT NULL CHECK (role IN ('owner', 'admin', 'subscriber')),
      show_in text NOT NULL DEFAULT 'feed' CHECK (show_in IN ('chats', 'feed', 'both')),
      topics jsonb,
      muted_until double precision,
      joined_at double precision NOT NULL,
      PRIMARY KEY (channel_id, member_id)
    )`
  yield* sql`CREATE INDEX channel_members_member ON channel_members (member_id)`
  yield* sql`CREATE UNIQUE INDEX channel_members_one_owner ON channel_members (channel_id) WHERE role = 'owner'`
  yield* sql`
    CREATE TABLE channel_links (
      channel_id text NOT NULL REFERENCES channels (id) ON DELETE CASCADE,
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      section_id text REFERENCES sections (id) ON DELETE SET NULL,
      position double precision NOT NULL,
      topic_ids jsonb,
      linked_by text NOT NULL,
      PRIMARY KEY (channel_id, group_id)
    )`
  yield* sql`CREATE INDEX channel_links_group ON channel_links (group_id, position)`
  yield* sql`
    CREATE TABLE feed_prefs (
      person_id text PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
      prefs jsonb NOT NULL
    )`

  // Folders pick channels one by one (whole, or some topics): [{channelId, topicIds}].
  yield* sql`ALTER TABLE chat_folders ADD COLUMN channels jsonb NOT NULL DEFAULT '[]'`
  yield* sql`ALTER TABLE conversations ADD COLUMN channel_id text`
  yield* sql`CREATE UNIQUE INDEX conversations_channel ON conversations (channel_id) WHERE channel_id IS NOT NULL`
  yield* sql`ALTER TABLE conversations DROP CONSTRAINT conversations_kind_check`
  yield* sql`
    ALTER TABLE conversations ADD CONSTRAINT conversations_kind_check
    CHECK (kind IN ('chat', 'room', 'bot-chat', 'channel'))`
  // A channel's posts newest first, for the Feed.
  yield* sql`CREATE INDEX messages_channel_posts ON messages (conversation_id, created_at DESC, id DESC) WHERE thread_root_id IS NULL`

  yield* sql`
    CREATE FUNCTION nawah_channel_handle_clash() RETURNS trigger AS $$
    BEGIN
      IF NEW.handle IS NOT NULL AND EXISTS (SELECT 1 FROM accounts WHERE handle = NEW.handle) THEN
        RAISE EXCEPTION 'handle % is taken', NEW.handle USING ERRCODE = 'unique_violation';
      END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql`
  yield* sql`
    CREATE FUNCTION nawah_account_handle_clash() RETURNS trigger AS $$
    BEGIN
      IF EXISTS (SELECT 1 FROM channels WHERE handle = NEW.handle) THEN
        RAISE EXCEPTION 'handle % is taken', NEW.handle USING ERRCODE = 'unique_violation';
      END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql`
  yield* sql`
    CREATE TRIGGER channels_handle_clash BEFORE INSERT OR UPDATE OF handle ON channels
    FOR EACH ROW EXECUTE FUNCTION nawah_channel_handle_clash()`
  yield* sql`
    CREATE TRIGGER accounts_handle_clash BEFORE INSERT OR UPDATE OF handle ON accounts
    FOR EACH ROW EXECUTE FUNCTION nawah_account_handle_clash()`
})
