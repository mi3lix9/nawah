import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Bot summaries in Groups (specs/bot-summaries/SPEC.md §1–2).
 * - `bot_places.summaries*`: the Bot owner's settings in one Group; at most one Bot reads a Group (`bot_places_reader`).
 *   `groups.summaries_off`: an admin turned summaries off there, for every Bot.
 * - `summary_choices`: what one member wants to see of a Group's summaries; no row: everything.
 * - `readings`, `reading_items`, `reading_item_sources`: what the Bot made of a room, once for everyone. A reading covers
 *   the messages after `from_seq` up to `through_seq`; `first_seq` also takes in the sources of the open items it got.
 *   `main_seq` is the room's last main-flow message then: the Now line holds until another one comes.
 * - `private_messages`: what one person sees. Never a column on `messages`: everything that reads those would leak it.
 *   `first_seq`..`through_seq` is what its answer (or the T3 thread it goes on in) was made from.
 *   A reading `interrupted` before it had a result counts toward the day but doesn't hold the room back; a `failed` one does.
 * - `bot_turns.summary_kind`, `summary_id`: the reading or private message the turn works for; null on every other turn.
 * - `summary_threads`: their T3 threads, on the owner's computer; `delete_at` set: nothing goes on there, and it goes.
 * - `summary_changes`: what the triggers took away, until the server has told the people it was for.
 *
 * Taking things away is done by triggers, so no code path that deletes a message or a member can forget it.
 */
export const botSummaries = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient

  yield* sql`
    ALTER TABLE bot_places
      ADD COLUMN summaries boolean NOT NULL DEFAULT false,
      ADD COLUMN summaries_min integer NOT NULL DEFAULT 30 CHECK (summaries_min BETWEEN 10 AND 500),
      ADD COLUMN summaries_per_day integer NOT NULL DEFAULT 10 CHECK (summaries_per_day BETWEEN 1 AND 48),
      ADD COLUMN summaries_follow_ups boolean NOT NULL DEFAULT true`
  yield* sql`CREATE UNIQUE INDEX bot_places_reader ON bot_places (group_id) WHERE summaries`
  yield* sql`ALTER TABLE groups ADD COLUMN summaries_off boolean NOT NULL DEFAULT false`
  yield* sql`
    CREATE TABLE summary_choices (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      topics boolean NOT NULL DEFAULT true,
      now_line boolean NOT NULL DEFAULT true,
      daily_story boolean NOT NULL DEFAULT true,
      PRIMARY KEY (person_id, group_id)
    )`

  yield* sql`
    CREATE TABLE readings (
      id text PRIMARY KEY,
      conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      state text NOT NULL CHECK (state IN ('queued', 'running', 'published', 'failed', 'interrupted')),
      first_seq integer NOT NULL DEFAULT 0,
      from_seq integer NOT NULL DEFAULT 0,
      through_seq integer NOT NULL DEFAULT 0,
      main_seq integer NOT NULL DEFAULT 0,
      now_line text,
      source_changed boolean NOT NULL DEFAULT false,
      created_at double precision NOT NULL,
      dispatched_at double precision,
      started_at double precision,
      ended_at double precision
    )`
  yield* sql`CREATE UNIQUE INDEX readings_open ON readings (conversation_id) WHERE state IN ('queued', 'running')`
  yield* sql`CREATE INDEX readings_conversation ON readings (conversation_id, through_seq DESC)`
  yield* sql`CREATE INDEX readings_group ON readings (group_id, created_at)`
  yield* sql`
    CREATE TABLE reading_items (
      id text PRIMARY KEY,
      reading_id text NOT NULL REFERENCES readings (id) ON DELETE CASCADE,
      conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      position integer NOT NULL,
      kind text NOT NULL CHECK (kind IN ('needs', 'decided', 'done', 'coming', 'fyi', 'promise')),
      title text NOT NULL,
      text text NOT NULL,
      people jsonb NOT NULL DEFAULT '[]'::jsonb,
      due double precision,
      created_at double precision NOT NULL,
      settled_at double precision
    )`
  yield* sql`CREATE INDEX reading_items_conversation ON reading_items (conversation_id, created_at DESC)`
  yield* sql`CREATE INDEX reading_items_reading ON reading_items (reading_id)`
  yield* sql`
    CREATE TABLE reading_item_sources (
      item_id text NOT NULL REFERENCES reading_items (id) ON DELETE CASCADE,
      message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      PRIMARY KEY (item_id, message_id)
    )`
  yield* sql`CREATE INDEX reading_item_sources_message ON reading_item_sources (message_id)`

  yield* sql`
    CREATE TABLE private_messages (
      id text PRIMARY KEY,
      conversation_id text NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      bot_id text NOT NULL REFERENCES bots (id) ON DELETE CASCADE,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('topics', 'answer', 'loose-end')),
      content jsonb NOT NULL,
      after_seq integer NOT NULL,
      client_id text,
      turn_id text,
      first_seq integer NOT NULL DEFAULT 0,
      through_seq integer NOT NULL DEFAULT 0,
      source_changed boolean NOT NULL DEFAULT false,
      created_at double precision NOT NULL,
      closed_at double precision
    )`
  yield* sql`CREATE INDEX private_messages_person ON private_messages (person_id, conversation_id)`
  yield* sql`CREATE INDEX private_messages_conversation ON private_messages (conversation_id)`
  yield* sql`
    CREATE UNIQUE INDEX private_messages_topics ON private_messages (person_id, conversation_id) WHERE kind = 'topics'`
  // A question sent again after a dropped connection is the same one.
  yield* sql`
    CREATE UNIQUE INDEX private_messages_client ON private_messages (person_id, client_id) WHERE client_id IS NOT NULL`
  // Questions without an answer, looked at every few seconds (`PrivateMessages.recover`).
  yield* sql`
    CREATE INDEX private_messages_waiting ON private_messages (created_at)
    WHERE kind = 'answer' AND closed_at IS NULL AND content ->> 'answer' IS NULL AND content ->> 'failed' = 'false'`
  yield* sql`
    CREATE TABLE private_message_sources (
      private_message_id text NOT NULL REFERENCES private_messages (id) ON DELETE CASCADE,
      message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      position integer NOT NULL,
      PRIMARY KEY (private_message_id, message_id)
    )`
  yield* sql`CREATE INDEX private_message_sources_message ON private_message_sources (message_id)`

  yield* sql`ALTER TABLE bot_turns ADD COLUMN summary_kind text CHECK (summary_kind IN ('reading', 'ask')),
                                   ADD COLUMN summary_id text`
  yield* sql`CREATE INDEX bot_turns_summary ON bot_turns (summary_id) WHERE summary_id IS NOT NULL`

  yield* sql`
    CREATE TABLE summary_threads (
      connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
      t3_thread_id text NOT NULL,
      created_at double precision NOT NULL,
      delete_at double precision,
      tries integer NOT NULL DEFAULT 0,
      PRIMARY KEY (connector_id, t3_thread_id)
    )`
  yield* sql`CREATE INDEX summary_threads_due ON summary_threads (delete_at)`
  yield* sql`
    CREATE TABLE summary_changes (
      id bigserial PRIMARY KEY,
      conversation_id text,
      person_id text,
      private_message_id text,
      -- Set alone with person_id: they joined a Group that a Bot reads.
      group_id text
    )`

  // ---- a source went or changed ----------------------------------------------------------------------------
  // The lock order of everything here, so a person's edit or delete never fails because of a Bot's result:
  // - Whoever changes or deletes messages holds each message, then (this function) the readings it is in, their items and
  //   the private messages, one message after another. It may so hold a reading and still need the next message.
  // - Whoever saves a result (`ReadingService.publish`, `PrivateMessages.keepAnswer`) takes the conversation, then its
  //   one reading or private message, and waits for nothing after that: the messages it names FOR KEY SHARE and the items
  //   it closes are taken with SKIP LOCKED. A named message it can't have is being deleted, so nothing is saved.
  // Taking the named messages first, in any order, would not do: it would hold a later message of a thread while waiting
  // for the reading that the delete of an earlier one holds.
  // Each mark comes before the delete beside it: it waits for a result being saved, and the delete then sees what was.
  yield* sql`
    CREATE FUNCTION summaries_source_changed() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      -- Once per reading, however many messages one statement takes.
      UPDATE readings SET now_line = NULL, source_changed = true
        WHERE conversation_id = OLD.conversation_id AND OLD.seq BETWEEN first_seq AND through_seq
          AND (now_line IS NOT NULL OR (state = 'running' AND NOT source_changed));
      DELETE FROM reading_items WHERE id IN (SELECT item_id FROM reading_item_sources WHERE message_id = OLD.id);
      UPDATE private_messages SET source_changed = true
        WHERE conversation_id = OLD.conversation_id AND kind = 'answer' AND NOT source_changed
          AND OLD.seq BETWEEN first_seq AND through_seq;
      -- An answer goes with a message it names, or with any it was made from when it names none.
      DELETE FROM private_messages p
        WHERE p.conversation_id = OLD.conversation_id AND p.kind = 'answer' AND p.content ->> 'answer' IS NOT NULL
          AND (EXISTS (SELECT 1 FROM private_message_sources s
                       WHERE s.private_message_id = p.id AND s.message_id = OLD.id)
               OR (OLD.seq BETWEEN p.first_seq AND p.through_seq
                   AND NOT EXISTS (SELECT 1 FROM private_message_sources s WHERE s.private_message_id = p.id)));
      RETURN OLD;
    END $$`
  // A reply still streaming isn't read, so its growing text changes nothing.
  yield* sql`
    CREATE TRIGGER summaries_source_edited AFTER UPDATE OF body, content, thread_title, deleted_at ON messages
    FOR EACH ROW WHEN (OLD.kind IN ('text', 'bot-reply') AND NOT OLD.streaming AND (
      OLD.body IS DISTINCT FROM NEW.body OR OLD.content IS DISTINCT FROM NEW.content
      OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at
      OR (OLD.thread_title IS NOT NULL AND OLD.thread_title IS DISTINCT FROM NEW.thread_title)))
    EXECUTE FUNCTION summaries_source_changed()`
  // Before, not after: the foreign keys would take the source rows first, and the items would stay.
  yield* sql`
    CREATE TRIGGER summaries_source_deleted BEFORE DELETE ON messages
    FOR EACH ROW WHEN (OLD.kind IN ('text', 'bot-reply')) EXECUTE FUNCTION summaries_source_changed()`

  // ---- someone lost the room, or the Bot did ---------------------------------------------------------------
  yield* sql`
    CREATE FUNCTION summaries_participant_left() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF left(OLD.member_id, 2) = 'b_' THEN
        DELETE FROM readings WHERE conversation_id = OLD.conversation_id AND bot_id = OLD.member_id;
        DELETE FROM private_messages WHERE conversation_id = OLD.conversation_id AND bot_id = OLD.member_id;
      ELSE
        DELETE FROM private_messages WHERE conversation_id = OLD.conversation_id AND person_id = OLD.member_id;
        IF EXISTS (SELECT 1 FROM readings WHERE conversation_id = OLD.conversation_id) THEN
          INSERT INTO summary_changes (conversation_id, person_id) VALUES (OLD.conversation_id, OLD.member_id);
        END IF;
      END IF;
      RETURN NULL;
    END $$`
  yield* sql`
    CREATE TRIGGER summaries_participant_left AFTER DELETE ON participants
    FOR EACH ROW EXECUTE FUNCTION summaries_participant_left()`
  // What they chose ends with their stay: a Bot that returns starts with summaries off.
  yield* sql`
    CREATE FUNCTION summaries_member_left() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF left(OLD.member_id, 2) = 'b_' THEN
        UPDATE bot_places SET summaries = DEFAULT, summaries_min = DEFAULT, summaries_per_day = DEFAULT,
                              summaries_follow_ups = DEFAULT
          WHERE bot_id = OLD.member_id AND group_id = OLD.group_id;
      ELSE
        DELETE FROM summary_choices WHERE person_id = OLD.member_id AND group_id = OLD.group_id;
      END IF;
      RETURN NULL;
    END $$`
  yield* sql`
    CREATE TRIGGER summaries_member_left AFTER DELETE ON group_members
    FOR EACH ROW EXECUTE FUNCTION summaries_member_left()`

  yield* sql`
    CREATE FUNCTION summaries_member_joined() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF EXISTS (SELECT 1 FROM bot_places WHERE group_id = NEW.group_id AND summaries) THEN
        INSERT INTO summary_changes (group_id, person_id) VALUES (NEW.group_id, NEW.member_id);
      END IF;
      RETURN NULL;
    END $$`
  yield* sql`
    CREATE TRIGGER summaries_member_joined AFTER INSERT ON group_members
    FOR EACH ROW WHEN (left(NEW.member_id, 2) = 'p_') EXECUTE FUNCTION summaries_member_joined()`

  // ---- summaries turned off --------------------------------------------------------------------------------
  yield* sql`
    CREATE FUNCTION summaries_turned_off() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      DELETE FROM readings WHERE group_id = NEW.group_id AND bot_id = NEW.bot_id;
      DELETE FROM private_messages WHERE bot_id = NEW.bot_id
        AND conversation_id IN (SELECT id FROM conversations WHERE group_id = NEW.group_id);
      RETURN NULL;
    END $$`
  yield* sql`
    CREATE TRIGGER summaries_turned_off AFTER UPDATE OF summaries ON bot_places
    FOR EACH ROW WHEN (OLD.summaries AND NOT NEW.summaries) EXECUTE FUNCTION summaries_turned_off()`

  // ---- what to tell people ---------------------------------------------------------------------------------
  yield* sql`
    CREATE FUNCTION summaries_note_change() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_TABLE_NAME = 'private_messages' THEN
        INSERT INTO summary_changes (conversation_id, person_id, private_message_id)
          VALUES (OLD.conversation_id, OLD.person_id, OLD.id);
      ELSE
        INSERT INTO summary_changes (conversation_id) VALUES (OLD.conversation_id);
      END IF;
      RETURN NULL;
    END $$`
  yield* sql`
    CREATE TRIGGER summaries_private_gone AFTER DELETE ON private_messages
    FOR EACH ROW WHEN (OLD.closed_at IS NULL) EXECUTE FUNCTION summaries_note_change()`
  yield* sql`
    CREATE TRIGGER summaries_item_gone AFTER DELETE ON reading_items
    FOR EACH ROW EXECUTE FUNCTION summaries_note_change()`
  yield* sql`
    CREATE TRIGGER summaries_reading_gone AFTER DELETE ON readings
    FOR EACH ROW WHEN (OLD.now_line IS NOT NULL) EXECUTE FUNCTION summaries_note_change()`
  yield* sql`
    CREATE TRIGGER summaries_line_gone AFTER UPDATE OF now_line ON readings
    FOR EACH ROW WHEN (OLD.now_line IS NOT NULL AND NEW.now_line IS NULL) EXECUTE FUNCTION summaries_note_change()`
})
