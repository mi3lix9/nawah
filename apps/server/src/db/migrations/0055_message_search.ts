import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Search in every chat (`MessageSearch`). Both indexes hold only what search finds; their predicate must stay the one
 * the query writes, as literal SQL.
 * - `messages_newest`: the newest messages first, for words that are everywhere: the walk soon has a page.
 * - `messages_body_trgm`: the messages with three letters in a row, for rarer words. Needs `pg_trgm`, which comes with
 *   Postgres and which a database's owner may add. Where the server's role may not, search works without it, slower.
 */
export const messageSearch = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE INDEX messages_newest ON messages (created_at DESC, id DESC)
    WHERE deleted_at IS NULL AND kind IN ('text', 'bot-reply')`
  yield* sql
    .withTransaction(
      Effect.gen(function* () {
        yield* sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`
        yield* sql`
          CREATE INDEX messages_body_trgm ON messages USING gin (body gin_trgm_ops)
          WHERE deleted_at IS NULL AND kind IN ('text', 'bot-reply')`
      }),
    )
    .pipe(
      Effect.catchTag("SqlError", () =>
        Effect.logWarning("No pg_trgm in this database: searching every chat is slower on a big server"),
      ),
    )
})
