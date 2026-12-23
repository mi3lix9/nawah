import { PgClient, PgMigrator } from "@effect/sql-pg"
import { BunServices } from "@effect/platform-bun"
import { Context, Effect, Layer, Redacted, String as Str } from "effect"
import { Migrator, SqlClient } from "effect/sql"
import { migrations } from "./migrations/index.ts"

/**
 * Two pools on one database. The app client maps snake_case columns to camelCase;
 * the cluster's own SQL storage and the migrator speak raw snake_case, so they get
 * the plain client (exposed as `ClusterSql`).
 */
export class ClusterSql extends Context.Service<ClusterSql, SqlClient.SqlClient>()("@nawah/server/db/ClusterSql") {}

export const dbLayer = (url: string, timeouts: Pick<PgClient.PgPoolConfig, "idleTimeout" | "connectTimeout"> = {}) => {
  const cfg = { url: Redacted.make(url), maxConnections: 10, ...timeouts }
  const raw = PgClient.layer(cfg)
  const migrate = PgMigrator.layer({ loader: Migrator.fromRecord(migrations) }).pipe(
    Layer.provide(BunServices.layer),
    Layer.provide(raw),
  )
  const cluster = Layer.effect(ClusterSql, Effect.service(SqlClient.SqlClient)).pipe(Layer.provide(raw))
  const app = PgClient.layer({ ...cfg, transformResultNames: Str.snakeToCamel })
  // Migrations run first; `app` and `ClusterSql` come up after them.
  return Layer.mergeAll(app, cluster).pipe(Layer.provide(migrate.pipe(Layer.orDie)))
}
