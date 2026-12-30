import { Config, Effect } from "effect"
import { ownerSettings, templateSettings } from "./ownerSettings.ts"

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
  /** Signs web chat visitor tokens; unset, one the database keeps (`visitorSecret`). */
  const webChatSecret = yield* Config.String("WEB_CHAT_SECRET").pipe(
    Config.withDefault(""),
    Config.map((k) => k.trim() || null),
  )
  /** Keys the hashes of banned emails; unset, one the database keeps. Changing it lets banned emails sign up again. */
  const banSecret = yield* Config.String("NAWAH_BAN_SECRET").pipe(
    Config.withDefault(""),
    Config.map((k) => k.trim() || null),
  )
  /** Behind a reverse proxy you run: take the client IP from `x-forwarded-for`. Off, the socket's address. */
  const trustProxy = yield* Config.Boolean("TRUST_PROXY").pipe(Config.withDefault(false))
  /** What the server owner chose (specs/server-owner/SPEC.md): the mode, who gets in, what is on, limits. */
  const owner = yield* ownerSettings
  /** The gallery of Bot templates: where the public one is, GitHub's token, who may take templates out. */
  const templates = yield* templateSettings
  return {
    port,
    owner,
    templates,
    webChatSecret,
    banSecret,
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
