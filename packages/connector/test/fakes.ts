import { BunHttpServer } from "@effect/platform-bun"
import {
  ConnectorRevoked,
  ConnectorRpcs,
  type CommandResult,
  type ConnectorCommand,
  type TurnEvent,
} from "@nawah/contracts"
import { Effect, Layer, PubSub, Queue, Scope, Stream } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { T3Rpcs, type T3Command, type T3Config, type T3ProjectCreate, type T3ThreadItem } from "../src/t3/schema.ts"

/** A free local port: bind to 0, read it, release it. */
export const freePort = () => {
  const s = Bun.serve({ port: 0, fetch: () => new Response("") })
  const port = s.port as number
  void s.stop(true)
  return port
}

const bearer = (req: HttpServerRequest.HttpServerRequest) => (req.headers.authorization ?? "").replace(/^Bearer /, "")

type Peer = { upstream?: ReturnType<typeof Bun.connect> extends Promise<infer S> ? S : never; queue: Array<Uint8Array> }

/**
 * A TCP proxy in front of a fake server, so a test can cut the network for real:
 * `dropAll` destroys every open connection, `block` refuses new ones until unblocked.
 */
export const startProxy = (targetPort: number) => {
  const clients = new Set<{ end: () => void }>()
  let blocked = false
  const listener = Bun.listen<Peer>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(client) {
        if (blocked) return void client.end()
        client.data = { queue: [] }
        clients.add(client)
        void Bun.connect({
          hostname: "127.0.0.1",
          port: targetPort,
          socket: {
            data: (_up, chunk) => void client.write(chunk),
            close: () => void client.end(),
            error: () => void client.end(),
          },
        }).then((upstream) => {
          client.data.upstream = upstream
          for (const chunk of client.data.queue) upstream.write(chunk)
          client.data.queue = []
        })
      },
      data(client, chunk) {
        if (client.data.upstream) client.data.upstream.write(chunk)
        else client.data.queue.push(chunk)
      },
      close(client) {
        clients.delete(client)
        client.data?.upstream?.end()
      },
      error() {},
    },
  })
  return {
    port: listener.port,
    dropAll: () => {
      for (const c of clients) c.end()
      clients.clear()
    },
    block: (on: boolean) => void (blocked = on),
    stop: () => void listener.stop(true),
  }
}

// ---- fake T3 ------------------------------------------------------------------------------

export const T3_TOKEN = "t3-test-token"
export const PROJECT = { id: "proj-1", title: "Demo", workspaceRoot: "/tmp/demo" }

/** State outlives the server, so a test can drop the sockets and bring the server back. */
export class FakeT3State {
  readonly commands: Array<T3Command> = []
  readonly tickets = new Set<string>()
  /** Events T3 has already sent for a thread; a new subscriber gets their outcome as one snapshot. */
  readonly history = new Map<string, Array<T3ThreadItem>>()
  readonly live = new Map<string, PubSub.PubSub<T3ThreadItem>>()
  shellModel: { instanceId: string; model: string } | null = { instanceId: "claudeAgent", model: "claude-test" }
  /** What `projects.mutate` was asked to create. */
  readonly projectsMade: Array<typeof T3ProjectCreate.Type> = []
  /** Projects T3 has besides the demo one. */
  readonly extraProjects: Array<{ id: string; title: string; workspaceRoot: string }> = []
  /** The project's own default model in T3, when it has one. */
  projectDefault: { instanceId: string; model: string } | null = null
  /** T3's server config: what `server.getConfig` returns. */
  providers: Array<T3Config["providers"][number]> = [
    {
      instanceId: "claudeAgent",
      driver: "claudeAgent",
      displayName: "Claude",
      enabled: true,
      models: [{ slug: "claude-test", name: "Claude Test" }],
      skills: [{ name: "machine-skill", description: "On every project", enabled: true }],
    },
  ]
  /** What `server.refreshProviders` scans per folder; null: an older T3 without that method. */
  folderSkills: Record<string, T3Config["providers"][number]["skills"]> | null = {}
  /** The runtime mode T3 reports for the shell thread `old`. */
  shellMode: string | undefined = undefined
  failDispatch: string | null = null
  /** `settings.mcpServers`, as `server.updateSettings` patches it; failSettings: the session lacks `providers:manage`. */
  readonly mcpServers: Record<string, unknown> = {}
  /** Projects T3 sends again in a second snapshot: the ones whose folder has no git remote (`enrichmentSnapshotItem`). */
  readonly resent: Array<{ id: string; title: string; workspaceRoot: string }> = []
  /** More threads of the shell. */
  readonly extraThreads: Array<{ id: string; projectId: string }> = []
  failSettings = false
  /** T3 0.1.18's tag hiding: `hideTaggedThreads` and `hiddenThreadTags`. */
  hideTaggedThreads = false
  hiddenThreadTags: Array<string> = []
  /** Thread ids `thread.tag.set` refuses, as T3 does for a thread it doesn't have. */
  readonly missingThreads = new Set<string>()
  /** Every `thread.tag.set` fails with this, as an older T3 or a busy one would. */
  failTag: string | null = null
  version = "0.1.16"
  protocol = 2

  hub(threadId: string) {
    let hub = this.live.get(threadId)
    if (!hub) {
      hub = Effect.runSync(PubSub.unbounded<T3ThreadItem>())
      this.live.set(threadId, hub)
    }
    return hub
  }

  /** What T3 sends when the thread changes. */
  emit(threadId: string, type: string, payload: unknown) {
    const item: T3ThreadItem = {
      kind: "event",
      sequence: (this.history.get(threadId)?.length ?? 0) + 1,
      event: { type, payload },
    }
    this.history.set(threadId, [...(this.history.get(threadId) ?? []), item])
    Effect.runSync(PubSub.publish(this.hub(threadId), item))
  }
  /** The thread as T3 sends it to a new subscriber: each row once, as it is now. */
  snapshot(threadId: string): T3ThreadItem {
    const rows = { run: new Map(), message: new Map(), "turn-item": new Map() }
    let thread: { title: string } | undefined
    for (const item of this.history.get(threadId) ?? []) {
      if (!("event" in item)) continue
      const { type, payload } = item.event as { type: string; payload: any }
      const table = rows[type.split(".")[0] as keyof typeof rows]
      if (table) table.set(payload.id, payload)
      else if (type.startsWith("thread.")) thread = payload
    }
    return {
      kind: "snapshot",
      projection: {
        ...(thread ? { thread } : {}),
        runs: [...rows.run.values()],
        messages: [...rows.message.values()],
        turnItems: [...rows["turn-item"].values()],
      },
    }
  }
  of(type: string, threadId: string) {
    return this.commands.filter((c) => c.type === type && "threadId" in c && c.threadId === threadId)
  }
}

export const t3Server = (state: FakeT3State, port: number) => {
  const handlers = T3Rpcs.toLayer({
    "orchestration.dispatchCommand": (command) =>
      command.type === "thread.tag.set" && (state.failTag !== null || state.missingThreads.has(command.threadId))
        ? Effect.fail({
            _tag: "OrchestrationV2DispatchCommandError",
            message: state.failTag ?? `Thread ${command.threadId} is deleted.`,
          })
        : state.failDispatch === null
          ? Effect.sync(() => {
              state.commands.push(command)
              return { sequence: state.commands.length }
            })
          : Effect.fail({ _tag: "OrchestrationV2DispatchCommandError", message: state.failDispatch }),
    "projects.mutate": ({ projectId, title, workspaceRoot, ...command }) =>
      Effect.sync(() => {
        state.projectsMade.push({ ...command, projectId, title, workspaceRoot })
        state.extraProjects.push({ id: projectId, title, workspaceRoot })
        return { sequence: state.projectsMade.length }
      }),
    "server.getConfig": () => Effect.succeed({ providers: state.providers }),
    "server.refreshProviders": ({ instanceId, cwd }) =>
      state.folderSkills === null
        ? Effect.fail({ _tag: "RpcMethodNotFound", message: "Unknown method" })
        : Effect.succeed({
            providers: state.providers
              .filter((p) => p.instanceId === instanceId)
              .map((p) => ({
                instanceId,
                workspaceSnapshots: [{ cwd, skills: [...(p.skills ?? []), ...(state.folderSkills![cwd] ?? [])] }],
              })),
          }),
    "server.updateSettings": ({ patch }) =>
      state.failSettings
        ? Effect.fail({
            _tag: "EnvironmentAuthorizationError",
            message: "The authenticated token is missing required scope: providers:manage.",
          })
        : Effect.sync(() => {
            for (const [name, server] of Object.entries(patch.mcpServers ?? {}))
              if (server === null) delete state.mcpServers[name]
              else state.mcpServers[name] = server
            if (patch.hideTaggedThreads !== undefined) state.hideTaggedThreads = patch.hideTaggedThreads
            if (patch.hiddenThreadTags !== undefined) state.hiddenThreadTags = [...patch.hiddenThreadTags]
            return {}
          }),
    "server.getSettings": () =>
      Effect.succeed({
        mcpServers: state.mcpServers,
        hideTaggedThreads: state.hideTaggedThreads,
        hiddenThreadTags: state.hiddenThreadTags,
        other: "kept out",
      }),
    "orchestration.subscribeShell": () =>
      Stream.fromIterable([
        {
          kind: "snapshot" as const,
          snapshot: {
            projects: [
              state.projectDefault ? { ...PROJECT, defaultModelSelection: state.projectDefault } : PROJECT,
              ...state.extraProjects.map((p) => ({ ...p, defaultModelSelection: state.projectDefault })),
            ],
            threads: [
              ...state.extraThreads,
              ...(state.shellModel
                ? [
                    {
                      id: "old",
                      projectId: PROJECT.id,
                      modelSelection: state.shellModel,
                      updatedAt: "2026-01-01",
                      ...(state.shellMode ? { runtimeMode: state.shellMode } : {}),
                    },
                  ]
                : []),
            ],
          },
        },
        { kind: "snapshot" as const, snapshot: { projects: state.resent, threads: [] } },
        { kind: "synchronized" },
      ]),
    "orchestration.subscribeThread": ({ threadId }) =>
      Stream.unwrap(
        Effect.gen(function* () {
          const sub = yield* PubSub.subscribe(state.hub(threadId))
          return Stream.make<Array<T3ThreadItem>>(state.snapshot(threadId)).pipe(
            Stream.concat(Stream.fromSubscription(sub)),
          )
        }),
      ),
  })
  const ticket = HttpRouter.add(
    "POST",
    "/api/auth/websocket-ticket/rpc",
    Effect.gen(function* () {
      const req = yield* HttpServerRequest.HttpServerRequest
      if (bearer(req) !== T3_TOKEN) return HttpServerResponse.text("no", { status: 401 })
      const t = `ticket-${state.tickets.size + 1}`
      state.tickets.add(t)
      return yield* HttpServerResponse.json({ ticket: t, expiresAt: "2099-01-01T00:00:00Z" })
    }),
  )
  const environment = HttpRouter.add(
    "GET",
    "/.well-known/t3/environment",
    HttpServerResponse.jsonUnsafe({
      serverVersion: state.version,
      orchestrationProtocolVersion: state.protocol,
      label: "fake",
    }),
  )
  const rpc = RpcServer.layerHttp({ group: T3Rpcs, path: "/ws", protocol: "websocket" }).pipe(
    Layer.provide(handlers),
    Layer.provide(RpcSerialization.layerJson),
  )
  return HttpRouter.serve(Layer.mergeAll(rpc, ticket, environment), {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(Layer.provide(BunHttpServer.layer({ port })))
}

// ---- fake Nawah ---------------------------------------------------------------------------

export const CONNECTOR_TOKEN = "connector-test-token"

export class FakeNawahState {
  readonly hellos: Array<unknown> = []
  readonly results: Array<CommandResult> = []
  readonly events: Array<TurnEvent> = []
  readonly claims: Array<{ code: string; machineName: string }> = []
  readonly commands = Effect.runSync(Queue.unbounded<ConnectorCommand | "revoke">())
  connections = 0
  send(cmd: ConnectorCommand) {
    Effect.runSync(Queue.offer(this.commands, cmd))
  }
  revoke() {
    Effect.runSync(Queue.offer(this.commands, "revoke"))
  }
}

export const nawahServer = (state: FakeNawahState, port: number) => {
  const handlers = ConnectorRpcs.toLayer({
    "connector.hello": (payload) =>
      Effect.sync(() => {
        state.hellos.push(payload)
        state.connections++
        return { connectorId: "conn-1" as never }
      }),
    "connector.commands": () =>
      Stream.fromQueue(state.commands).pipe(
        Stream.flatMap((c) => (c === "revoke" ? Stream.fail(new ConnectorRevoked()) : Stream.make(c))),
      ),
    "connector.result": (result) => Effect.sync(() => void state.results.push(result)),
    "connector.turnEvent": ({ event }) => Effect.sync(() => void state.events.push(event)),
  })
  const claim = HttpRouter.add(
    "POST",
    "/api/connectors/claim",
    Effect.gen(function* () {
      const req = yield* HttpServerRequest.HttpServerRequest
      const body = (yield* req.json) as { code: string; machineName: string }
      state.claims.push(body)
      if (body.code !== "GOOD-CODE") return HttpServerResponse.text("expired", { status: 410 })
      return yield* HttpServerResponse.json({ connectorId: "conn-1", token: CONNECTOR_TOKEN })
    }),
  )
  const rpc = RpcServer.layerHttp({ group: ConnectorRpcs, path: "/connector", protocol: "websocket" }).pipe(
    Layer.provide(handlers),
    Layer.provide(RpcSerialization.layerJson),
  )
  return HttpRouter.serve(Layer.mergeAll(rpc, claim), { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provide(BunHttpServer.layer({ port })),
  )
}

/** Runs a fake server in its own scope; closing the returned scope drops every socket. */
export const launch = <E>(layer: Layer.Layer<never, E>) =>
  Effect.gen(function* () {
    const scope = yield* Scope.make()
    yield* Layer.build(layer).pipe(Scope.provide(scope))
    return scope
  })
