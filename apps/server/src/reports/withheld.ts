import { NotFound } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient, Statement } from "effect/sql"

// Items nobody but their author sees (specs/safety/REPORTS.md §3): reported ones while they wait, and what someone banned
// had made public. `withheld` holds their ids, whatever they are. Every query that answers a reader asks one of these.

/** `withheld.by` of what hides while its report waits; a ban's own are under its decision. */
export const BY_REPORTS = "reports"

/** `item`, by `author`, may be shown to `viewer`. SQL expressions; `viewer` may be a plain id. */
export const notWithheld = (
  sql: SqlClient.SqlClient,
  item: Statement.Fragment,
  author: Statement.Fragment,
  viewer: string | Statement.Fragment,
) => sql`(${author} = ${viewer} OR NOT EXISTS (SELECT 1 FROM withheld wh WHERE wh.item_id = ${item}))`

/** Those of `ids` that are withheld. */
export const withheldAmong = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, ids: ReadonlyArray<string>) {
  if (ids.length === 0) return new Set<string>()
  const rows = yield* sql<{
    id: string
  }>`SELECT DISTINCT item_id AS id FROM withheld WHERE item_id = ANY(${ids}::text[])`
  return new Set(rows.map((r) => r.id))
})

/** For who acts on a message by its id: NotFound when it is hidden from them. */
export const requireShown = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  row: { readonly id: string; readonly authorId: string },
  actor: string,
) {
  if (row.authorId === actor) return
  if ((yield* withheldAmong(sql, [row.id]).pipe(Effect.orDie)).size > 0)
    return yield* new NotFound({ what: "message", id: row.id })
})
