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
  /** Group photos live in an S3-compatible bucket; without all four of these there are none. */
  const s3 = {
    endpoint: yield* Config.String("S3_ENDPOINT").pipe(Config.withDefault("")),
    bucket: yield* Config.String("S3_BUCKET").pipe(Config.withDefault("")),
    accessKeyId: yield* Config.String("S3_ACCESS_KEY_ID").pipe(Config.withDefault("")),
    secretAccessKey: yield* Config.String("S3_SECRET_ACCESS_KEY").pipe(Config.withDefault("")),
    region: yield* Config.String("S3_REGION").pipe(Config.withDefault("auto")),
  }
  /** Without a bucket, uploaded media live in this directory. */
  const mediaDir = yield* Config.String("MEDIA_DIR").pipe(Config.withDefault(".data/media"))
  /** Email Connections send replies through Resend with this key; without it they are stored in `email_outbox`. */
  const resendApiKey = yield* Config.String("RESEND_API_KEY").pipe(
    Config.withDefault(""),
    Config.map((k) => k.trim() || null),
  )
  /** Signs web chat visitor tokens; unset, a key made at start (fine for dev: visitors get a new token on restart). */
  const webChatSecret = yield* Config.String("WEB_CHAT_SECRET").pipe(
    Config.withDefault(""),
    Config.map((k) => k.trim() || null),
  )
  /** Behind a reverse proxy you run: take the client IP from `x-forwarded-for`. Off, the socket's address. */
  const trustProxy = yield* Config.Boolean("TRUST_PROXY").pipe(Config.withDefault(false))
  /** Where the public gallery of Bot templates is published; `off` leaves this server's own and Nawah's. */
  const registryUrl = yield* Config.String("BOT_REGISTRY_URL").pipe(
    Config.withDefault("https://raw.githubusercontent.com/mi3lix9/nawah/registry/v1"),
    Config.map((url) =>
      url.trim() === "off"
        ? null
        : url
            .trim()
            .replace(/\/index\.json$/, "")
            .replace(/\/+$/, ""),
    ),
  )
  /** Raises GitHub's rate limit for template links. Only public repositories are ever read with it. */
  const githubToken = yield* Config.Redacted("GITHUB_TOKEN").pipe(Config.withDefault(null))
  /** The people who may take templates out of this server's gallery: their ids (`p_…`), with commas between. */
  const adminIds = yield* Config.String("NAWAH_ADMINS").pipe(
    Config.withDefault(""),
    Config.map((ids) => new Set(ids.split(",").map((id) => id.trim()))),
  )
  return {
    templates: { registryUrl, githubToken, adminIds },
    port,
    webChatSecret,
    trustProxy,
    mediaDir,
    resendApiKey,
    photos: s3.endpoint && s3.bucket && s3.accessKeyId && s3.secretAccessKey ? s3 : null,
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
