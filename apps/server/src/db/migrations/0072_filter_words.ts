import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * The words and links the server's owner added to the filter (specs/safety/FILTER-AND-BLOCK.md). `key` is `text` as it is
 * matched, so one word is there once however it is written.
 */
export const filterWords = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE filter_words (
      id text PRIMARY KEY,
      key text NOT NULL UNIQUE,
      text text NOT NULL,
      link boolean NOT NULL,
      added_at double precision NOT NULL
    )`
})
