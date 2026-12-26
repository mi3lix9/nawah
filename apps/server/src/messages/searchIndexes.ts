import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"

/** What search finds; `MessageSearch` writes the same as literal SQL, so that the planner matches the indexes. */
const FOUND = "deleted_at IS NULL AND kind IN ('text', 'bot-reply')"

/**
 * - `messages_newest`: the newest messages first, for words that are everywhere: the walk soon has a page.
 * - `messages_search_trgm`: the messages with three letters in a row, for rarer words. Needs `pg_trgm`, which comes
 *   with Postgres and which a database's owner may add.
 */
const INDEXES = [
  { name: "messages_newest", on: "messages (created_at DESC, id DESC)", needs: null },
  {
    name: "messages_search_trgm",
    on: "messages USING gin (nawah_search_text(body) gin_trgm_ops)",
    needs: "CREATE EXTENSION IF NOT EXISTS pg_trgm",
  },
] as const

/** Any number that no other advisory lock of the server uses. */
export const SEARCH_INDEX_LOCK = 5_505_505_505

/**
 * Builds the indexes of search in every chat that aren't there, without holding up anyone who writes. Not a migration:
 * those hold their locks until all are done, and on a big server this takes minutes. Search works without them, slower.
 * One server at a time; a build that was cut off leaves an invalid index, which is dropped and built again. What fails
 * is logged and tried again at the next start, so a `pg_trgm` allowed later gets its index too.
 */
export const buildSearchIndexes = Effect.scoped(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    // The lock belongs to a connection, and CONCURRENTLY refuses a transaction: one connection, kept to the end.
    const connection = yield* sql.reserve
    const run = (text: string, params: ReadonlyArray<unknown> = []) =>
      connection.executeUnprepared(text, params, undefined) as Effect.Effect<
        ReadonlyArray<Record<string, unknown>>,
        never
      >
    // Never waits for it: a waiting query would be one more thing the build of the other server waits for.
    const [lock] = yield* run(`SELECT pg_try_advisory_lock(${SEARCH_INDEX_LOCK}) AS mine`)
    if (lock?.["mine"] !== true) return
    yield* Effect.addFinalizer(() => run(`SELECT pg_advisory_unlock(${SEARCH_INDEX_LOCK})`).pipe(Effect.ignoreCause))
    let built = 0
    for (const { name, on, needs } of INDEXES)
      yield* Effect.gen(function* () {
        const [there] = yield* run(`SELECT indisvalid AS valid FROM pg_index WHERE indexrelid = to_regclass('${name}')`)
        if (there?.["valid"] === true) return
        if (needs !== null) yield* run(needs)
        if (there) yield* run(`DROP INDEX CONCURRENTLY IF EXISTS ${name}`)
        yield* run(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${name} ON ${on} WHERE ${FOUND}`)
        built++
        yield* Effect.logInfo(`Built the search index ${name}`)
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning(`No search index ${name}: searching every chat is slower on a big server`, cause),
        ),
      )
    // Fills `messages_search_words` (0055), which says how common a word is. Later the autovacuum keeps it.
    if (built > 0) yield* run("ANALYZE messages")
  }),
).pipe(Effect.catchCause((cause) => Effect.logWarning("Building the search indexes failed", cause)))

/** Starts with the server, in the background. */
export const SearchIndexes = Layer.effectDiscard(Effect.forkScoped(buildSearchIndexes))
