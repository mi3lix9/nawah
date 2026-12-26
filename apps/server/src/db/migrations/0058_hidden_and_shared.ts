import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * - `message_hides`: "Delete only for me". The message's place (`seq`, thread, main flow) is copied, so unread counts
 *   ask this table alone while nothing is hidden. None of it ever changes on a message.
 * - `messages.media_kind`, `messages.has_link`: what `messages.shared` lists, each with an index that holds only the
 *   messages of that kind, in the order they are paged.
 */
export const hiddenAndShared = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE message_hides (
      member_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
      conversation_id text NOT NULL,
      thread_root_id text,
      main_flow boolean NOT NULL,
      seq integer NOT NULL,
      at double precision NOT NULL,
      PRIMARY KEY (member_id, message_id)
    )`
  yield* sql`CREATE INDEX message_hides_message ON message_hides (message_id)`
  yield* sql`CREATE INDEX message_hides_place ON message_hides (member_id, conversation_id, seq)`
  yield* sql`CREATE INDEX message_hides_thread ON message_hides (thread_root_id, member_id) WHERE thread_root_id IS NOT NULL`

  yield* sql`
    ALTER TABLE messages ADD COLUMN media_kind text CHECK (media_kind IN ('photos', 'files', 'voice')),
                         ADD COLUMN has_link boolean NOT NULL DEFAULT false`
  // An album holds one group of kinds, so its first item says which.
  yield* sql`
    UPDATE messages m SET media_kind = CASE md.kind WHEN 'voice' THEN 'voice' WHEN 'image' THEN 'photos' WHEN 'video' THEN 'photos' ELSE 'files' END
    FROM media md WHERE m.content ->> '_tag' = 'media' AND md.id = m.content -> 'items' -> 0 ->> 'mediaId'`
  // As findLinks reads a body: https only, and not inside code.
  yield* sql`
    UPDATE messages SET has_link = true
    WHERE deleted_at IS NULL AND kind IN ('text', 'bot-reply') AND body LIKE '%https://%'
      AND regexp_replace(regexp_replace(body, ${"```.*?```"}, ' ', 'g'), ${"`[^`\\n]*`"}, ' ', 'g') ~ ${"https://[^\\s<>\"'`]"}`
  yield* sql`
    CREATE INDEX messages_media_kind ON messages (conversation_id, media_kind, seq DESC)
    WHERE media_kind IS NOT NULL AND deleted_at IS NULL`
  yield* sql`
    CREATE INDEX messages_links ON messages (conversation_id, seq DESC) WHERE has_link AND deleted_at IS NULL`
})
