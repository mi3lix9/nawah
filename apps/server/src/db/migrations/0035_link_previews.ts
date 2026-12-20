import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Link previews. `link_previews` keeps a fetched page's Open Graph tags, one row per URL, refetched after a day
 * (`ok` false: nothing to show, retried after an hour). A message names the link it previews in `link_url`;
 * `link_preview_off` is set when its author took the preview away, so an edit doesn't bring one back.
 */
export const linkPreviews = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE link_previews (
      url text PRIMARY KEY,
      ok boolean NOT NULL,
      site_name text NOT NULL DEFAULT '',
      title text,
      description text,
      image_media_id text REFERENCES media (id) ON DELETE SET NULL,
      fetched_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX link_previews_image ON link_previews (image_media_id) WHERE image_media_id IS NOT NULL`
  yield* sql`ALTER TABLE messages ADD COLUMN link_url text, ADD COLUMN link_preview_off boolean NOT NULL DEFAULT false`
})
