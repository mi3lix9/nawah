import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Stickers (specs/stickers/SPEC.md).
 * - `sticker_packs`: a person's (`owner_id`) or a Group's (`group_id`). `stickers`: a pack's stickers, in `position` order.
 *   Neither is ever hard-deleted: `deleted_at` takes them out of packs and libraries, while messages, reactions and
 *   saved stickers that point at them keep working.
 * - `sticker_library`: the packs in a person's own list (made and added), in their order.
 * - `saved_stickers`: single stickers a person saved; `seq` orders them.
 * - `messages.stickers`: the spans over the body (`StickerSpan`), like `mentions`.
 * - `reactions.sticker_id`: a sticker reaction. `emoji` stays the fallback, and the kind of a reaction is its sticker,
 *   else its emoji (a sticker id is longer than any emoji, so the two never meet).
 */
export const stickers = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE sticker_packs (
      id text PRIMARY KEY,
      name text NOT NULL,
      owner_id text REFERENCES people (id) ON DELETE SET NULL,
      group_id text REFERENCES groups (id) ON DELETE SET NULL,
      share text NOT NULL CHECK (share IN ('private', 'link')),
      created_at double precision NOT NULL,
      deleted_at double precision,
      CHECK (owner_id IS NULL OR group_id IS NULL)
    )`
  yield* sql`CREATE INDEX sticker_packs_owner ON sticker_packs (owner_id) WHERE owner_id IS NOT NULL`
  yield* sql`CREATE INDEX sticker_packs_group ON sticker_packs (group_id) WHERE group_id IS NOT NULL`
  yield* sql`
    CREATE TABLE stickers (
      id text PRIMARY KEY,
      pack_id text NOT NULL REFERENCES sticker_packs (id),
      position integer NOT NULL,
      media_id text NOT NULL REFERENCES media (id),
      format text NOT NULL CHECK (format IN ('image', 'video', 'lottie')),
      width integer,
      height integer,
      name text NOT NULL,
      tags jsonb NOT NULL,
      sound_media_id text REFERENCES media (id),
      sound_ms integer,
      created_at double precision NOT NULL,
      deleted_at double precision
    )`
  yield* sql`CREATE INDEX stickers_pack ON stickers (pack_id, position) WHERE deleted_at IS NULL`
  // What lets `MediaService.open` serve them to anyone signed in.
  yield* sql`CREATE INDEX stickers_media ON stickers (media_id)`
  yield* sql`CREATE INDEX stickers_sound ON stickers (sound_media_id) WHERE sound_media_id IS NOT NULL`
  yield* sql`
    CREATE TABLE sticker_library (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      pack_id text NOT NULL REFERENCES sticker_packs (id) ON DELETE CASCADE,
      position integer NOT NULL,
      PRIMARY KEY (person_id, pack_id)
    )`
  yield* sql`CREATE INDEX sticker_library_pack ON sticker_library (pack_id)`
  yield* sql`
    CREATE TABLE saved_stickers (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      sticker_id text NOT NULL REFERENCES stickers (id) ON DELETE CASCADE,
      seq bigint GENERATED ALWAYS AS IDENTITY,
      PRIMARY KEY (person_id, sticker_id)
    )`
  yield* sql`ALTER TABLE messages ADD COLUMN stickers jsonb NOT NULL DEFAULT '[]'`
  // "Was I ever shown this sticker": the messages that hold it.
  yield* sql`CREATE INDEX messages_stickers ON messages USING gin (stickers jsonb_path_ops) WHERE stickers <> '[]'::jsonb`
  yield* sql`ALTER TABLE reactions ADD COLUMN sticker_id text REFERENCES stickers (id)`
  yield* sql`ALTER TABLE reactions DROP CONSTRAINT reactions_pkey`
  yield* sql`CREATE UNIQUE INDEX reactions_kind ON reactions (message_id, COALESCE(sticker_id, emoji), member_id)`
  yield* sql`CREATE INDEX reactions_sticker ON reactions (sticker_id) WHERE sticker_id IS NOT NULL`
})
