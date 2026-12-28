import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * A Bot's threads stay out of its owner's T3 lists (T3 tags them `T3_HIDDEN_TAG`).
 * - `hide_in_t3`: on for every Bot, old ones too.
 * - `t3_hidden_synced`: its computer tagged (or untagged) the T3 threads of its earlier turns as `hide_in_t3` says. False
 *   here, so each computer tags the old threads when it is next on (`T3Hiding`).
 */
export const hideBotThreads = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    ALTER TABLE bots
      ADD COLUMN hide_in_t3 boolean NOT NULL DEFAULT true,
      ADD COLUMN t3_hidden_synced boolean NOT NULL DEFAULT false`
})
