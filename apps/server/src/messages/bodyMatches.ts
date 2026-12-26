import type { SqlClient } from "effect/sql"
import { likeEscape } from "../util.ts"

/** Message `m` has `text` in it, both as `searchText` compares them (`nawah_search_text`, migration 0055). */
export const bodyMatches = (sql: SqlClient.SqlClient, text: string) =>
  sql`nawah_search_text(m.body) LIKE nawah_search_text(${`%${likeEscape(text)}%`}::text)`
