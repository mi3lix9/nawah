import { Duration, Effect, Layer, Ref, Schema, Stream } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import * as Socket from "effect/socket/Socket"
import {
  CAPABILITY_ALL_STEPS,
  CAPABILITY_BOT_RECIPES,
  CAPABILITY_BOT_SKILLS,
  CAPABILITY_DELETE_THREAD,
  CAPABILITY_HIDE_THREADS,
  CAPABILITY_MODE_CAP,
  CAPABILITY_RESUME,
  CAPABILITY_SKILLS,
  ClaimResponse,
  ConnectorRevoked,
  ConnectorRpcs,
} from "@nawah/contracts"
import { backoff } from "./backoff.ts"
import { layerBunWebSocketConstructor } from "./bunSocket.ts"
import { makeRunner, type Turns } from "./runner.ts"
import { T3Client } from "./t3/T3Client.ts"

export class ClaimError extends Schema.TaggedError<ClaimError>()("ClaimError", { message: Schema.String }) {}

/** `POST <nawah>/api/connectors/claim`: trade the one-time link code for a long-lived connector token. */
export const claim = (nawahUrl: string, code: string, machineName: string) =>
  Effect.tryPromise({
    try: async () => {
      const res = await fetch(`${nawahUrl.replace(/\/+$/, "")}/api/connectors/claim`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, machineName }),
      })
      if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 410)
        throw new Error("The link code is wrong, used or expired. Create a new one in Settings → My computers.")
      if (!res.ok) throw new Error(`Nawah answered HTTP ${res.status}.`)
      return Schema.decodeUnknownSync(ClaimResponse)(await res.json())
    },
    catch: (e) => new ClaimError({ message: e instanceof Error ? e.message : String(e) }),
  })

export interface SessionInfo {
  readonly nawahUrl: string
  readonly connectorToken: string
  readonly machineName: string
  readonly t3Version: string
  readonly connectorVersion: string
  /** The name of Nawah's MCP server in T3 (`registerMcpServer`); left out: it has none there. */
  readonly mcpServer?: string | null
}

/** One socket to Nawah: hello, then commands until the stream or socket ends. Followers end with it. */
/** T3 tags threads from 0.1.18; one whose version it didn't say ("unknown", while T3 was down) is given the benefit. */
export const tagsThreads = (t3Version: string) => {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(t3Version)
  if (!m) return true
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])]
  return major > 0 || minor > 1 || (minor === 1 && patch >= 18)
}

const session = (info: SessionInfo, onHello: Effect.Effect<void>, turns: Turns) =>
  Effect.scoped(
    Effect.gen(function* () {
      const context = yield* Layer.build(
        RpcClient.layerProtocolSocket().pipe(
          Layer.provide(
            Socket.layerWebSocket(`${info.nawahUrl.replace(/\/+$/, "").replace(/^http/, "ws")}/connector`, {
              headers: { Authorization: `Bearer ${info.connectorToken}` },
            }),
          ),
          Layer.provide(layerBunWebSocketConstructor),
          Layer.provide(RpcSerialization.layerJson),
        ),
      )
      const client = yield* RpcClient.make(ConnectorRpcs).pipe(Effect.provideContext(context))
      yield* client["connector.hello"]({
        machineName: info.machineName,
        t3Version: info.t3Version,
        connectorVersion: info.connectorVersion,
        // Nawah only lets a person run a Bot on this computer when it says it can put a recipe in place.
        capabilities: [
          CAPABILITY_BOT_RECIPES,
          CAPABILITY_SKILLS,
          CAPABILITY_MODE_CAP,
          CAPABILITY_BOT_SKILLS,
          CAPABILITY_RESUME,
          CAPABILITY_ALL_STEPS,
          CAPABILITY_DELETE_THREAD,
          ...(tagsThreads(info.t3Version) ? [CAPABILITY_HIDE_THREADS] : []),
        ],
      })
      yield* onHello
      const runner = yield* makeRunner(turns, undefined, undefined, info.mcpServer)
      const sink = {
        result: (result: Parameters<(typeof client)["connector.result"]>[0]) => client["connector.result"](result),
        turnEvent: (event: Parameters<(typeof client)["connector.turnEvent"]>[0]["event"]) =>
          client["connector.turnEvent"]({ event }),
      }
      yield* client["connector.commands"]().pipe(
        Stream.runForEach((cmd) => Effect.forkScoped(runner.handle(cmd, sink))),
      )
    }),
  )

export type LinkEnd = "revoked"

/**
 * Keeps one Nawah session alive: reconnects with backoff (1 s → 30 s, jittered) until Nawah says
 * the token is revoked. Returns `"revoked"` then; otherwise never returns.
 */
export const keepLinked = (
  info: SessionInfo,
  log: (line: string) => Effect.Effect<void> = () => Effect.void,
): Effect.Effect<LinkEnd, never, T3Client> =>
  Effect.gen(function* () {
    const attempts = yield* Ref.make(0)
    const turns: Turns = new Map()
    while (true) {
      const outcome = yield* session(
        info,
        Ref.set(attempts, 0).pipe(Effect.andThen(log("connected to Nawah"))),
        turns,
      ).pipe(
        Effect.as("closed" as const),
        Effect.catch((e) => Effect.succeed(e instanceof ConnectorRevoked ? ("revoked" as const) : e)),
      )
      if (outcome === "revoked") return "revoked" as const
      const n = yield* Ref.getAndUpdate(attempts, (x) => x + 1)
      const wait = backoff(n)
      yield* log(
        `Nawah connection ${outcome === "closed" ? "closed" : "failed"}; retrying in ${Math.round(Duration.toMillis(wait) / 100) / 10} s`,
      )
      yield* Effect.sleep(wait)
    }
  })
