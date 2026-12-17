import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** A room can show an emoji instead of #; null keeps the #. */
export const roomIcons = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE rooms ADD COLUMN icon text`
})
