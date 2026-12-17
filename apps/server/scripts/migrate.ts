/** Applies the server's migrations to a database: `bun apps/server/scripts/migrate.ts <postgres-url>`. */
import { BunRuntime } from "@effect/platform-bun"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { dbLayer } from "../src/db/Db.ts"

const url = process.argv[2]
if (!url) throw new Error("usage: bun apps/server/scripts/migrate.ts <postgres-url>")

Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const [{ n }] = (yield* sql<{ n: number }>`SELECT count(*)::int AS n FROM effect_sql_migrations`) as [{ n: number }]
  console.log(`migrated: ${n} migrations applied`)
}).pipe(Effect.provide(dbLayer(url)), BunRuntime.runMain)
