import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Stories (specs: owner decisions 2026-12-20).
 * - `stories`: one row per story. `owner_kind` person or group, `owner_id` the person or Group; `author_id` who posted
 *   (a Group admin for a Group story). A media story points at `media_id`, a text card has `text` and `background`.
 *   `audience` is the `StoryAudience` JSON (null for a Group story). Never hard-deleted: `deleted_at` hides it, and
 *   messages that quote it keep their `story_id`.
 * - `story_views`: who opened it, with their reaction.
 * - `close_friends`: the owner's list. `story_hidden`: owners a viewer hid (`owner_key` is a person or Group id).
 * - `story_settings`: "Turn off stories"; a missing row means on.
 * - `messages.story_id` / `story_reaction`: a reply or reaction to a story.
 */
export const stories = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE stories (
      id text PRIMARY KEY,
      owner_kind text NOT NULL CHECK (owner_kind IN ('person', 'group')),
      owner_id text NOT NULL,
      author_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      content_kind text NOT NULL CHECK (content_kind IN ('media', 'text')),
      media_id text REFERENCES media (id),
      text text,
      background integer,
      caption text NOT NULL DEFAULT '',
      mentions jsonb NOT NULL DEFAULT '[]',
      audience jsonb,
      close_friends boolean NOT NULL DEFAULT false,
      created_at double precision NOT NULL,
      expires_at double precision NOT NULL,
      keep_on_profile boolean NOT NULL DEFAULT false,
      allow_saving boolean NOT NULL DEFAULT true,
      deleted_at double precision,
      CHECK ((content_kind = 'media' AND media_id IS NOT NULL) OR (content_kind = 'text' AND text IS NOT NULL AND background IS NOT NULL))
    )`
  yield* sql`CREATE INDEX stories_owner ON stories (owner_id, created_at DESC)`
  yield* sql`CREATE INDEX stories_author ON stories (author_id, created_at DESC)`
  yield* sql`CREATE INDEX stories_media ON stories (media_id) WHERE media_id IS NOT NULL`
  yield* sql`
    CREATE TABLE story_views (
      story_id text NOT NULL REFERENCES stories (id) ON DELETE CASCADE,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      viewed_at double precision NOT NULL,
      reaction text,
      PRIMARY KEY (story_id, person_id)
    )`
  yield* sql`CREATE INDEX story_views_person ON story_views (person_id)`
  yield* sql`
    CREATE TABLE close_friends (
      owner_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      created_at double precision NOT NULL,
      PRIMARY KEY (owner_id, person_id),
      CHECK (owner_id <> person_id)
    )`
  yield* sql`CREATE INDEX close_friends_person ON close_friends (person_id)`
  yield* sql`
    CREATE TABLE story_hidden (
      viewer_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      owner_key text NOT NULL,
      PRIMARY KEY (viewer_id, owner_key)
    )`
  yield* sql`
    CREATE TABLE story_settings (
      person_id text PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
      enabled boolean NOT NULL DEFAULT true
    )`
  yield* sql`ALTER TABLE messages ADD COLUMN story_id text REFERENCES stories (id) ON DELETE SET NULL, ADD COLUMN story_reaction text`
})
