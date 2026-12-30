import { expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestApp } from "../../test/support.ts"

const SPEC = new URL("../../../../specs/account-deletion/SPEC.md", import.meta.url)

it.layer(TestApp, { timeout: "120 seconds" })("every column that can hold a person", (it) => {
  it.effect("has a decision in specs/account-deletion/SPEC.md §4", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const rows = yield* sql<{ name: string }>`
        SELECT c.table_name || '.' || c.column_name AS name
        FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
        WHERE table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.data_type IN ('text', 'jsonb', 'json', 'ARRAY')
          AND c.table_name NOT LIKE 'cluster%' AND c.table_name <> 'effect_sql_migrations'`
      const spec = yield* Effect.promise(() => Bun.file(SPEC).text())
      const decided = [...spec.matchAll(/^\| `(\w+)` \| ([\w, ]+) \| .+ \|$/gm)].flatMap(([, table, columns]) =>
        columns!.split(", ").map((c) => `${table}.${c}`),
      )
      expect(rows.map((r) => r.name).sort()).toEqual(decided.sort())
    }),
  )
})
