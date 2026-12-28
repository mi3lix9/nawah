import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { Effect, Option, Schema } from "effect"

export const ConnectorConfig = Schema.Struct({
  nawahUrl: Schema.String,
  connectorToken: Schema.String,
  t3Url: Schema.String,
  t3Token: Schema.String,
  /** Lets `forget` revoke the T3 session this connector issued. Absent when the user pasted a token. */
  t3SessionId: Schema.optional(Schema.String),
  /** The name of Nawah's MCP server in this T3 (`newMcpServerName`); absent until the first `start`. */
  mcpServer: Schema.optional(Schema.String),
  /**
   * T3's tag hiding was turned on once (`hideTaggedThreads`, with the Bots' tag in `hiddenThreadTags`). Never again
   * after: the person may turn it off in T3.
   */
  t3HidingOn: Schema.optional(Schema.Boolean),
})
export type ConnectorConfig = typeof ConnectorConfig.Type

/** Exit code for "nothing to run until the user links again" (EX_CONFIG); service managers must not respawn on it. */
export const EXIT_NOT_LINKED = 78

export class ConfigError extends Schema.TaggedError<ConfigError>()("ConfigError", {
  message: Schema.String,
  exitCode: Schema.optional(Schema.Number),
}) {}

/** `NAWAH_CONNECTOR_CONFIG` overrides the default `~/.config/nawah/connector.json`. */
export const defaultConfigPath = () =>
  process.env.NAWAH_CONNECTOR_CONFIG ??
  join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "nawah", "connector.json")

const fail = (what: string, exitCode?: number) => (cause: unknown) =>
  new ConfigError({ message: `${what}: ${cause instanceof Error ? cause.message : String(cause)}`, exitCode })

export const loadConfig = (path = defaultConfigPath()) =>
  Effect.tryPromise({
    try: () => readFile(path, "utf8"),
    catch: (e) => e,
  }).pipe(
    Effect.map(Option.some),
    Effect.catch((e) =>
      (e as NodeJS.ErrnoException)?.code === "ENOENT"
        ? Effect.succeed(Option.none<string>())
        : Effect.fail(fail(`Cannot read ${path}`)(e)),
    ),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed(Option.none<ConnectorConfig>()),
        onSome: (text) =>
          Effect.try({
            try: () => JSON.parse(text) as unknown,
            catch: fail(`${path} is not valid JSON`, EXIT_NOT_LINKED),
          }).pipe(
            Effect.flatMap((json) =>
              Schema.decodeUnknownEffect(ConnectorConfig)(json).pipe(
                Effect.mapError(fail(`${path} is not a valid connector config`, EXIT_NOT_LINKED)),
              ),
            ),
            Effect.map(Option.some),
          ),
      }),
    ),
  )

/** Writes the credentials with mode 0600; the directory is created 0700. */
export const saveConfig = (config: ConnectorConfig, path = defaultConfigPath()) =>
  Effect.tryPromise({
    try: async () => {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 })
      await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
      await chmod(path, 0o600)
    },
    catch: fail(`Cannot write ${path}`),
  })

export const deleteConfig = (path = defaultConfigPath()) =>
  Effect.tryPromise({ try: () => rm(path, { force: true }), catch: fail(`Cannot delete ${path}`) })
