import { mkdir, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { Console, Effect, Option, Schema } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { T3_HIDDEN_TAG } from "@nawah/contracts"
import { claim, keepLinked, tagsThreads } from "./nawah.ts"
import {
  type ConnectorConfig,
  defaultConfigPath,
  deleteConfig,
  EXIT_NOT_LINKED,
  loadConfig,
  saveConfig,
} from "./config.ts"
import { DiscoverError, exchangePairingCode, findT3, issueSession, machineName, revokeSession } from "./discover.ts"
import { mcpServerEntry, newMcpServerName, oldMcpServers, runBridge } from "./mcpBridge.ts"
import { launchdPlist, SERVICE_NAME, systemdUnit } from "./service.ts"
import { T3Client } from "./t3/T3Client.ts"
import { threadSendViaCli } from "./t3/threadSend.ts"
import { T3Environment } from "./t3/schema.ts"
import { stableScript } from "./stableScript.ts"
import { version as VERSION } from "../package.json" with { type: "json" }

export class CliError extends Schema.TaggedError<CliError>()("CliError", {
  message: Schema.String,
  exitCode: Schema.optional(Schema.Number),
}) {}

const requireConfig = Effect.suspend(() => loadConfig()).pipe(
  Effect.flatMap(
    Option.match({
      onNone: () =>
        Effect.fail(
          new CliError({
            message: "Not linked yet. Run `nawah-connector connect <nawah-url> <code>`.",
            exitCode: EXIT_NOT_LINKED,
          }),
        ),
      onSome: Effect.succeed,
    }),
  ),
)

/** Where T3 is: `T3_URL` when set, else where `connect` found it. */
const t3UrlOf = (config: ConnectorConfig) => process.env.T3_URL?.replace(/\/+$/, "") ?? config.t3Url

/** The T3 version for `connector.hello`; "unknown" while T3 is down, so Nawah still sees the machine. */
const t3VersionOf = (url: string) =>
  Effect.tryPromise(async () => {
    const res = await fetch(`${url}/.well-known/t3/environment`, { signal: AbortSignal.timeout(5_000) })
    return Schema.decodeUnknownSync(T3Environment)(await res.json()).serverVersion
  }).pipe(Effect.orElseSucceed(() => "unknown"))

/** Revokes a T3 session this connector issued. A failure never stops the caller, but the user must learn it is still there. */
const revokeOrTell = (revoke: typeof revokeSession, id: string) =>
  revoke(id).pipe(
    Effect.catch((e) =>
      Console.log(`Could not revoke T3 session ${id} (${e.message}); remove it in T3 → Settings → Sharing & access.`),
    ),
  )

/**
 * Gives every agent in this T3 the Nawah MCP server, so a Bot's agent can read and act in its chats
 * without the user installing anything. Never stops the connector: Bots still answer without it.
 * Answers the name when T3 has it, else null.
 */
export const registerMcpServer = (name: string, spec: { runtime: string; script: string; configPath?: string }) =>
  Effect.gen(function* () {
    const t3 = yield* T3Client
    return yield* Effect.gen(function* () {
      // Earlier ones would give every agent the same tools twice.
      const old = oldMcpServers(yield* t3.mcpServers, name, spec.configPath)
      yield* t3.setMcpServers({ ...Object.fromEntries(old.map((o) => [o, null])), [name]: mcpServerEntry(spec) })
      yield* Console.log(`Bots can use Nawah tools (T3 MCP server "${name}").`)
      return name
    }).pipe(
      Effect.catch((e) =>
        Console.log(
          `Could not add the Nawah MCP server to T3 (${e.message}); Bots answer, but without Nawah tools. Run \`nawah-connector connect\` again to allow it.`,
        ).pipe(Effect.as(null)),
      ),
    )
  })

/**
 * Turns on T3's hiding of tagged threads, so the Bot threads tagged `T3_HIDDEN_TAG` leave its lists. Once: answers true when
 * T3 has it on now. Never stops the connector.
 */
export const turnOnT3Hiding = Effect.gen(function* () {
  const t3 = yield* T3Client
  return yield* t3.hideTagged(T3_HIDDEN_TAG).pipe(
    Effect.tap((changed) => (changed ? Console.log("T3 now hides the threads of Bots that hide them.") : Effect.void)),
    Effect.as(true),
    Effect.catch((e) =>
      Console.log(`Could not turn on hiding of Bot threads in T3 (${e.message}); they show in T3's lists.`).pipe(
        Effect.as(false),
      ),
    ),
  )
})

/** Takes Nawah's MCP server out of T3 again when the link ends. Never stops the caller. */
const unregisterMcpServer = (name: string) =>
  Effect.gen(function* () {
    yield* (yield* T3Client).setMcpServers({ [name]: null })
  }).pipe(
    Effect.timeout("10 seconds"),
    Effect.catch(() =>
      Console.log(
        `Could not remove the MCP server "${name}" from T3; it does nothing now, remove it in T3's settings.`,
      ),
    ),
  )

/** The path T3 and the service get for this script (`stableScript`). */
const scriptToKeep = Effect.tryPromise({
  try: () => stableScript(),
  catch: (e) =>
    new CliError({
      message: `Cannot keep a copy of the connector beside its config: ${e instanceof Error ? e.message : String(e)}`,
    }),
})

/** `revoke` is injectable so tests do not need the `t3` CLI. */
export const startLink = (revoke: typeof revokeSession = revokeSession) =>
  Effect.gen(function* () {
    const config = yield* requireConfig
    const t3Url = t3UrlOf(config)
    const t3Version = yield* t3VersionOf(t3Url)
    yield* Console.log(`Linked to ${config.nawahUrl}; T3 at ${t3Url} (${t3Version}).`)
    const end = yield* Effect.gen(function* () {
      const name = config.mcpServer ?? newMcpServerName()
      // Not saved: the next start makes another one, and removes this one.
      if (config.mcpServer === undefined) yield* saveConfig({ ...config, mcpServer: name }).pipe(Effect.ignore)
      const mcpServer = yield* registerMcpServer(name, {
        runtime: process.execPath,
        // Without the copy this run still works; only a later cleanup of npx's folder would break it.
        script: yield* scriptToKeep.pipe(Effect.orElseSucceed(() => process.argv[1] ?? "nawah-connector")),
        ...(process.env.NAWAH_CONNECTOR_CONFIG ? { configPath: defaultConfigPath() } : {}),
      })
      if (config.t3HidingOn !== true && tagsThreads(t3Version) && (yield* turnOnT3Hiding))
        yield* saveConfig({ ...config, mcpServer: name, t3HidingOn: true }).pipe(Effect.ignore)
      const end = yield* keepLinked(
        {
          nawahUrl: config.nawahUrl,
          connectorToken: config.connectorToken,
          machineName: machineName(),
          t3Version,
          connectorVersion: VERSION,
          mcpServer,
        },
        Console.log,
      )
      yield* unregisterMcpServer(name)
      return end
    }).pipe(Effect.provide(T3Client.layer({ url: t3Url, token: config.t3Token, threadSend: threadSendViaCli })))
    if (end === "revoked") {
      // The T3 session is only findable through the config, so revoke it first.
      if (config.t3SessionId !== undefined) yield* revokeOrTell(revoke, config.t3SessionId)
      // A newer `connect` may have replaced the file while this process ran: that link is not ours to delete.
      const current = yield* loadConfig().pipe(Effect.orElseSucceed(() => Option.none<ConnectorConfig>()))
      if (Option.isSome(current) && current.value.connectorToken !== config.connectorToken)
        return yield* new CliError({
          message: "This process's link was removed in Nawah, but a newer link exists in the config; kept it.",
          exitCode: EXIT_NOT_LINKED,
        })
      yield* deleteConfig()
      return yield* new CliError({
        message: "This computer was removed in Nawah. Deleted the local link; run `connect` again to re-link.",
        exitCode: EXIT_NOT_LINKED,
      })
    }
  })

export const start = startLink()

/**
 * Saves a freshly claimed link. Nothing may keep a T3 session whose id is stored nowhere: a failed save
 * revokes the new session, and the previous link's session is revoked once the new one is saved.
 */
export const saveLinked = (
  config: ConnectorConfig,
  revoke: typeof revokeSession = revokeSession,
  path = defaultConfigPath(),
) =>
  Effect.gen(function* () {
    const previous = yield* loadConfig(path).pipe(Effect.orElseSucceed(() => Option.none<ConnectorConfig>()))
    yield* saveConfig(config, path).pipe(
      Effect.tapError(() =>
        config.t3SessionId === undefined ? Effect.void : revokeOrTell(revoke, config.t3SessionId),
      ),
    )
    const old = Option.getOrUndefined(previous)?.t3SessionId
    if (old !== undefined && old !== config.t3SessionId) yield* revokeOrTell(revoke, old)
  })

const connect = Command.make(
  "connect",
  {
    nawahUrl: Argument.String("nawah-url"),
    code: Argument.String("code"),
    pairingCode: Flag.String("t3-pairing-code").pipe(
      Flag.withDescription("Only if the t3 CLI cannot issue a session: a code from `t3 auth pairing create`"),
      Flag.optional,
    ),
    noStart: Flag.Boolean("no-start").pipe(
      Flag.withDescription("Save the link and exit instead of starting"),
      Flag.withDefault(false),
    ),
  },
  Effect.fn("cli.connect")(function* ({ nawahUrl, code, pairingCode, noStart }) {
    const t3 = yield* findT3
    yield* Console.log(
      `Found T3 ${t3.version} at ${t3.url}${t3.known ? "" : " (not a version this connector was tested with)"}.`,
    )
    const session = yield* issueSession.pipe(
      Effect.catch((issueError) =>
        Option.isSome(pairingCode)
          ? exchangePairingCode(t3.url, pairingCode.value)
          : Effect.fail(
              new DiscoverError({
                message: `${issueError.message} Run \`t3 auth pairing create\` and pass the code as --t3-pairing-code.`,
              }),
            ),
      ),
    )
    // A rejected code must not leave the T3 session just issued behind.
    const claimed = yield* claim(nawahUrl, code, machineName()).pipe(
      Effect.tapError(() =>
        session.sessionId === undefined ? Effect.void : revokeOrTell(revokeSession, session.sessionId),
      ),
    )
    const config: ConnectorConfig = {
      nawahUrl: nawahUrl.replace(/\/+$/, ""),
      connectorToken: claimed.token,
      t3Url: t3.url,
      t3Token: session.token,
      ...(session.sessionId === undefined ? {} : { t3SessionId: session.sessionId }),
    }
    yield* saveLinked(config)
    yield* Console.log(`Linked. Credentials saved to ${defaultConfigPath()} (mode 0600).`)
    if (!noStart) yield* start
  }),
).pipe(
  Command.withDescription("Link this computer: get a T3 session, claim the Nawah link code, save both, then start"),
)

/** Run by T3 for each agent, never by hand: stdio MCP, forwarded to Nawah (see mcpBridge.ts). */
const mcp = Command.make("mcp", {}, () =>
  Effect.gen(function* () {
    const config = yield* loadConfig().pipe(Effect.orElseSucceed(() => Option.none<ConnectorConfig>()))
    const link = Option.match(config, {
      onNone: () => null,
      onSome: (c) => ({ nawahUrl: c.nawahUrl, connectorToken: c.connectorToken }),
    })
    yield* Effect.promise(() =>
      runBridge(process.stdin as AsyncIterable<Uint8Array>, (line) => void process.stdout.write(line), {
        link,
        t3ThreadId: process.env.T3CODE_THREAD_ID?.trim() || null,
        root: process.cwd(),
      }),
    )
  }),
).pipe(Command.withDescription("The MCP server T3 runs for each agent (stdio); `start` adds it to T3 for you"))

const startCmd = Command.make("start", {}, () => start).pipe(
  Command.withDescription("Connect to Nawah and run Bot turns in the local T3 Code (reconnects on its own)"),
)

const status = Command.make("status", {}, () =>
  Effect.gen(function* () {
    const config = yield* loadConfig()
    if (Option.isNone(config))
      return yield* Console.log("Not linked. Run `nawah-connector connect <nawah-url> <code>`.")
    const t3Url = t3UrlOf(config.value)
    const version = yield* t3VersionOf(t3Url)
    const ticket = yield* Effect.tryPromise(() =>
      fetch(`${t3Url}/api/auth/websocket-ticket/rpc`, {
        method: "POST",
        headers: { authorization: `Bearer ${config.value.t3Token}` },
      }),
    ).pipe(
      Effect.map((r) => r.status),
      Effect.orElseSucceed(() => 0),
    )
    yield* Console.log(`Nawah:  ${config.value.nawahUrl}`)
    yield* Console.log(`T3:     ${t3Url} (${version === "unknown" ? "not reachable" : version})`)
    yield* Console.log(
      `Session: ${ticket === 200 ? "ok" : ticket === 0 ? "unknown (T3 not reachable)" : `rejected by T3 (HTTP ${ticket}); run connect again`}`,
    )
    yield* Console.log(`Config: ${defaultConfigPath()}`)
  }),
).pipe(Command.withDescription("Show what this computer is linked to and whether T3 accepts the session"))

const installService = Command.make("install-service", {}, () =>
  Effect.gen(function* () {
    yield* requireConfig
    if (process.platform !== "darwin" && process.platform !== "linux")
      return yield* new CliError({
        message: "install-service works on Linux and macOS only. Here, run `start` yourself and leave it open.",
      })
    const spec = {
      runtime: process.execPath,
      script: yield* scriptToKeep,
      path: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    }
    if (process.platform === "darwin") {
      yield* Console.log(
        `Save this as ~/Library/LaunchAgents/app.nawah.connector.plist, then run:\n  launchctl load ~/Library/LaunchAgents/app.nawah.connector.plist\nAfter you remove this computer in Nawah, run launchctl unload on the same file: launchd cannot skip exit code 78 and would keep retrying.\n\n${launchdPlist(spec)}`,
      )
      return
    }
    const file = join(
      process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
      "systemd",
      "user",
      `${SERVICE_NAME}.service`,
    )
    yield* Effect.tryPromise({
      try: async () => {
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, systemdUnit(spec))
      },
      catch: (e) => new CliError({ message: `Cannot write ${file}: ${e instanceof Error ? e.message : String(e)}` }),
    })
    yield* Console.log(
      `Wrote ${file}. Start it, and keep it running after logout, with:\n  systemctl --user daemon-reload\n  systemctl --user enable --now ${SERVICE_NAME}\n  loginctl enable-linger "$USER"`,
    )
  }),
).pipe(
  Command.withDescription(
    "Run the connector in the background: writes a systemd user unit (prints a launchd plist on macOS)",
  ),
)

/** `revoke` is injectable so tests do not need the `t3` CLI. */
export const forgetLink = (revoke: typeof revokeSession = revokeSession) =>
  Effect.gen(function* () {
    // A config that cannot be read has no session id to revoke, but must still be deletable.
    const config = yield* loadConfig().pipe(Effect.orElseSucceed(() => Option.none<ConnectorConfig>()))
    // Before the revoke: it needs the session.
    if (Option.isSome(config) && config.value.mcpServer !== undefined)
      yield* unregisterMcpServer(config.value.mcpServer).pipe(
        Effect.provide(T3Client.layer({ url: t3UrlOf(config.value), token: config.value.t3Token })),
      )
    if (Option.isSome(config) && config.value.t3SessionId !== undefined) {
      yield* revoke(config.value.t3SessionId).pipe(
        Effect.tap(() => Console.log("Revoked the T3 session.")),
        Effect.catch((e) =>
          Console.log(`Could not revoke the T3 session (${e.message}). Remove it in T3 → Settings → Sharing & access.`),
        ),
      )
    }
    yield* deleteConfig()
    yield* Console.log(
      `Deleted ${defaultConfigPath()}. To stop Nawah using this computer, remove it under Settings → My computers.`,
    )
  })

const forget = Command.make("forget", {}, () => forgetLink()).pipe(
  Command.withDescription("Delete the saved credentials and revoke the T3 session this connector issued"),
)

export const cli = Command.make("nawah-connector").pipe(
  Command.withSubcommands([connect, startCmd, status, installService, forget, mcp]),
  Command.run({ version: VERSION }),
)
