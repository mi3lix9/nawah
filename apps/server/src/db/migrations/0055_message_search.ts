import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Tashkeel and the marks like it, and tatweel: from and to, as code points. */
const MARKS = [
  [0x0610, 0x061a],
  [0x0640, 0x0640],
  [0x064b, 0x065f],
  [0x0670, 0x0670],
  [0x06d6, 0x06dc],
  [0x06df, 0x06e8],
  [0x06ea, 0x06ed],
] as const
const marks = MARKS.flatMap(([from, to]) =>
  Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i)),
).join("")

/**
 * `nawah_search_text`: a text as message search compares it, the same as `searchText` in packages/contracts. `translate`
 * swaps the first letters one for one and drops the marks, which have no counterpart. Immutable, so an index can hold
 * it.
 *
 * `messages_search_words` has Postgres keep statistics of it (an index with a condition gives none): without them it
 * takes every word for a rare one, and reads all the messages with a common one.
 *
 * The indexes are built once the server runs (messages/searchIndexes.ts): here they would lock `messages`, and every
 * table the migrations before touched, for as long as they take.
 */
export const messageSearch = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql.unsafe(`
    CREATE FUNCTION nawah_search_text(body text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $$ SELECT translate(lower(body), 'أإآىة${marks}', 'ااايه') $$`)
  yield* sql`CREATE STATISTICS messages_search_words ON (nawah_search_text(body)) FROM messages`
})
