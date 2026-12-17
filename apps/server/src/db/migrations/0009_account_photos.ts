import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** People and Bots get a photo like Groups do: the image is in the PhotoStore, this is its cache key. */
export const accountPhotos = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE accounts ADD COLUMN photo_updated_at double precision`
})
