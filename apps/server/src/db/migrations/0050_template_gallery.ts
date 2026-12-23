import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * The last good copy of the public gallery's index, one for all instances: they read GitHub once an hour together, and
 * a restart while GitHub is down keeps the gallery and its blocklist.
 */
export const templateGallery = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE template_gallery (
      single boolean PRIMARY KEY DEFAULT true CHECK (single),
      url text NOT NULL,
      -- Text, not jsonb: it is only ever read whole.
      index_text text,
      blocklist jsonb,
      read_at double precision,
      tried_at double precision
    )`
})
