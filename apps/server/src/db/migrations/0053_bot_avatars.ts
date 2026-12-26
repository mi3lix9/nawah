import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** A Bot's drawn character (`BotAvatar`), shown over its photo; null: none. */
export const botAvatars = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE bots ADD COLUMN avatar jsonb`
})
