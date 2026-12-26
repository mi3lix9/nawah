import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { now } from "../util.ts"

/** Until when each of these people muted the thread; whoever has no mute that runs now isn't in it. */
export const threadMutes = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  personIds: ReadonlyArray<string>,
  rootId: string,
) {
  if (personIds.length === 0) return new Map<string, number>()
  const rows = yield* sql<{ personId: string; mutedUntil: number }>`
    SELECT person_id, muted_until FROM thread_mutes
    WHERE root_id = ${rootId} AND ${sql.in("person_id", personIds)} AND muted_until > ${yield* now}`
  return new Map(rows.map((r) => [r.personId, r.mutedUntil]))
})

export const threadMutedUntil = (sql: SqlClient.SqlClient, personId: string, rootId: string) =>
  Effect.map(threadMutes(sql, [personId], rootId), (m) => m.get(personId) ?? null)
