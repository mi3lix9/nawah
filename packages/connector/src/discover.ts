import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import { homedir, hostname } from "node:os"
import { join } from "node:path"
import { Effect, Schema } from "effect"
import { T3_PROTOCOL_VERSION, T3Environment } from "./t3/schema.ts"

export class DiscoverError extends Schema.TaggedError<DiscoverError>()("DiscoverError", { message: Schema.String }) {}

/** T3 versions the connector has been run against. Other versions work if the protocol number matches. */
export const KNOWN_T3_VERSIONS = ["0.1.16"]

/** `providers:manage`: T3 0.1.16 asks it for `server.updateSettings`, which gives its agents the Nawah MCP server. */
const SCOPES = ["orchestration:read", "orchestration:operate", "providers:manage"] as const
const LABEL = "Nawah connector"

const t3Home = () => process.env.T3CODE_HOME ?? join(homedir(), ".t3")

/** Where T3 keeps what `html_render` shows (`<id>.html`); `T3_ATTACHMENTS_DIR` overrides it. */
export const t3AttachmentsDir = () => process.env.T3_ATTACHMENTS_DIR ?? join(t3Home(), "userdata", "attachments")

const run = (cmd: string, args: ReadonlyArray<string>) =>
  Effect.callback<string, DiscoverError>((resume) => {
    execFile(cmd, [...args], { timeout: 30_000 }, (err, stdout, stderr) => {
      if (err) {
        const missing = (err as NodeJS.ErrnoException).code === "ENOENT"
        resume(
          Effect.fail(
            new DiscoverError({
              message: missing
                ? `The \`${cmd}\` command is not on PATH.`
                : `\`${cmd} ${args.join(" ")}\` failed: ${(stderr || err.message).trim().split("\n")[0]}`,
            }),
          ),
        )
      } else resume(Effect.succeed(stdout))
    })
  })

const fetchEnvironment = (url: string) =>
  Effect.tryPromise({
    try: async () => {
      const res = await fetch(`${url}/.well-known/t3/environment`, { signal: AbortSignal.timeout(5_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return Schema.decodeUnknownSync(T3Environment)(await res.json())
    },
    catch: () =>
      new DiscoverError({ message: `No T3 Code server answers at ${url}. Start T3 Code or run \`t3 serve\`.` }),
  })

/**
 * Finds the local T3 server and checks it speaks the protocol the connector knows.
 * 1. `T3_URL`
 * 2. `<T3CODE_HOME or ~/.t3>/userdata/server-runtime.json` (`origin`), written by every running `t3` server
 * 3. `http://127.0.0.1:3773`, T3's default port
 */
export const findT3 = Effect.gen(function* () {
  const fromEnv = process.env.T3_URL?.replace(/\/+$/, "")
  const fromFile = yield* Effect.tryPromise({
    try: async () => {
      const raw = JSON.parse(await readFile(join(t3Home(), "userdata", "server-runtime.json"), "utf8")) as {
        origin?: unknown
      }
      return typeof raw.origin === "string" ? raw.origin : undefined
    },
    catch: () => undefined,
  }).pipe(Effect.orElseSucceed(() => undefined))
  const url = (fromEnv ?? fromFile ?? "http://127.0.0.1:3773").replace(/\/+$/, "")
  const env = yield* fetchEnvironment(url)
  if (env.orchestrationProtocolVersion !== undefined && env.orchestrationProtocolVersion !== T3_PROTOCOL_VERSION)
    return yield* new DiscoverError({
      message: `T3 ${env.serverVersion} speaks orchestration protocol ${env.orchestrationProtocolVersion}; this connector speaks ${T3_PROTOCOL_VERSION}. Update nawah-connector.`,
    })
  return { url, version: env.serverVersion, known: KNOWN_T3_VERSIONS.includes(env.serverVersion) }
})

const IssuedSession = Schema.Struct({ token: Schema.String, sessionId: Schema.String })

/** The connector's own T3 session, issued through the local CLI so the user never copies a code. */
export const issueSession = run("t3", [
  "auth",
  "session",
  "issue",
  ...SCOPES.flatMap((s) => ["--scope", s]),
  "--label",
  LABEL,
  "--json",
]).pipe(
  Effect.flatMap((out) =>
    Schema.decodeUnknownEffect(IssuedSession)(JSON.parse(out)).pipe(
      Effect.mapError(() => new DiscoverError({ message: "`t3 auth session issue` printed something unexpected." })),
    ),
  ),
  Effect.map((s) => ({ token: s.token, sessionId: s.sessionId as string | undefined })),
)

/**
 * Fallback when the `t3` CLI is unavailable or cannot issue a session: the user runs
 * `t3 auth pairing create` and pastes the code; it is exchanged at `POST /oauth/token`
 * (RFC 8693 token exchange, as T3's own clients do).
 */
export const exchangePairingCode = (t3Url: string, code: string) =>
  Effect.tryPromise({
    try: async () => {
      const res = await fetch(`${t3Url}/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
          subject_token: code,
          subject_token_type: "urn:t3:params:oauth:token-type:environment-bootstrap",
          requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
          scope: SCOPES.join(" "),
          client_label: LABEL,
        }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = Schema.decodeUnknownSync(Schema.Struct({ access_token: Schema.String }))(await res.json())
      return { token: body.access_token, sessionId: undefined as string | undefined }
    },
    catch: (e) =>
      new DiscoverError({ message: `T3 rejected the pairing code (${e instanceof Error ? e.message : String(e)}).` }),
  })

export const revokeSession = (sessionId: string) =>
  run("t3", ["auth", "session", "revoke", sessionId]).pipe(Effect.asVoid)

/** Fits the server's MachineName rule: 1–100 chars, no control characters. */
export const machineName = (raw: string = process.env.NAWAH_MACHINE_NAME ?? hostname()) =>
  raw
    .replace(/\p{Cc}/gu, "")
    .trim()
    .slice(0, 100) || "computer"
