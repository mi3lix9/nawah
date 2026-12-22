import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * The remote images of a Bot's page: `[{ url, mediaId }]`, set once they are fetched (`message_media` gives its readers
 * access). NULL on a page is "not fetched": still under way for a new one, never for pages posted before this.
 */
export const pageImages = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE messages ADD COLUMN page_images jsonb`
})
