import { Config, Effect } from "effect"

/** Environment config with local-dev defaults (SPEC §19: Config instead of varlock). */
export const ServerConfig = Effect.gen(function* () {
  const port = yield* Config.Int("PORT").pipe(Config.withDefault(4410))
  const databaseUrl = yield* Config.String("DATABASE_URL").pipe(
    Config.withDefault("postgres://nawah:nawah@localhost:5433/nawah"),
  )
  const webOrigins = yield* Config.String("WEB_ORIGINS").pipe(Config.withDefault("http://localhost:4411"))
  /** Where connectors dial in; shown in the connect command. */
  const publicUrl = yield* Config.String("PUBLIC_URL").pipe(Config.withDefault("http://localhost:4410"))
  /** What clients show for this server (`GET /api/info`); unset is no name. */
  const serverName = yield* Config.String("NAWAH_SERVER_NAME").pipe(
    Config.withDefault(""),
    Config.map((n) => n.trim() || null),
  )
  return {
    port,
    serverName,
    databaseUrl,
    publicUrl,
    /** CORS allow-list: the configured web origins plus the T3 desktop custom frontend. */
    corsOrigins: [
      ...webOrigins
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
      "t3code://app",
    ],
  }
})
