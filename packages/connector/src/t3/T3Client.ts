import { Context, Duration, Effect, Layer, Schedule, Schema, Stream } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import * as Socket from "effect/socket/Socket"
import {
  RUNTIME_MODES,
  supportedMode,
  type Answers,
  type ModelSelection,
  type RuntimeMode,
  type T3Model,
  type T3Project,
  type TurnEvent,
} from "@nawah/contracts"
import { backoff } from "../backoff.ts"
import type { ListedSkill } from "../skills.ts"
import { makeTurnMapper, openRequestsOf, type TurnMapper } from "./mapEvents.ts"
import {
  T3_METHODS,
  T3_PROTOCOL_VERSION,
  T3Rpcs,
  T3TicketResult,
  type T3Command,
  type T3McpServer,
  type T3ModelSelection,
  type T3ProjectShell,
  type T3Skill,
  type T3ThreadShell,
} from "./schema.ts"
import type { ThreadSend } from "./threadSend.ts"

export class T3Error extends Schema.TaggedError<T3Error>()("T3Error", { message: Schema.String }) {}

export interface T3Config {
  /** e.g. `http://127.0.0.1:3773` */
  readonly url: string
  /** A T3 bearer session with orchestration:read and orchestration:operate. */
  readonly token: string
  /**
   * How messages reach a thread: through T3's MCP tools, so its agent reads them as coming from another agent and not
   * its user typing. Left out, or unavailable (no `t3` CLI): a `message.dispatch` on the socket.
   */
  readonly threadSend?: ThreadSend | undefined
}

/** How many times a thread follower reconnects before it gives up and fails the turn. */
const FOLLOW_RETRIES = 8
const SHELL_TIMEOUT = Duration.seconds(20)

const describe = (e: unknown): string => {
  if (typeof e === "object" && e !== null) {
    const o = e as { message?: unknown; _tag?: unknown }
    if (typeof o.message === "string" && o.message.length > 0) return o.message
    if (typeof o._tag === "string") return o._tag
  }
  return String(e)
}
const toT3Error = (e: unknown) => (e instanceof T3Error ? e : new T3Error({ message: describe(e) }))

/**
 * T3 refuses a thread's new mode while its last turn still runs, which is common for a moment after a stop: tried again
 * this often. The server waits 60 seconds for the start.
 */
const MODE_RETRY = { schedule: Schedule.spaced("2 seconds"), times: 5 }
const MODE_REFUSED =
  "T3 couldn't change this thread's permission mode; its last turn may still be running. Ask again in a moment, or stop that turn in T3 Code"

/** What a turn asks for: a mode, and the limit nothing that stands in for it may pass. */
export interface TurnRuntime {
  readonly mode: RuntimeMode
  readonly limit?: RuntimeMode | undefined
}

/** A provider's skills for `cwd` (its snapshot, else the machine's) that a person may call, once each, by name. */
export const skillsOf = (
  provider:
    | {
        readonly skills?: ReadonlyArray<T3Skill> | undefined
        readonly workspaceSnapshots?:
          | ReadonlyArray<{ readonly cwd: string; readonly skills: ReadonlyArray<T3Skill> }>
          | undefined
      }
    | undefined,
  cwd: string,
): ReadonlyArray<ListedSkill> => {
  const all = provider?.workspaceSnapshots?.find((s) => s.cwd === cwd)?.skills ?? provider?.skills ?? []
  const byName = new Map<string, ListedSkill>()
  for (const s of all)
    if (s.enabled !== false && s.userInvocable !== false && !byName.has(s.name))
      byName.set(s.name, {
        name: s.name,
        description: s.shortDescription ?? s.description ?? null,
        path: s.path ?? null,
      })
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 200)
}

const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`

export class T3Client extends Context.Service<
  T3Client,
  {
    readonly listProjects: Effect.Effect<ReadonlyArray<T3Project>, T3Error>
    /** `label` becomes a placeholder title (`<label> thread 1`) that T3 Code replaces once the first message has a `titleSeed`. */
    readonly createThread: (
      projectId: string,
      label: string,
      runtime: TurnRuntime,
      /** null: the project's default model. */
      model: ModelSelection | null,
    ) => Effect.Effect<string, T3Error>
    /**
     * The project of a folder: the one T3 already has at that path, else a new one (T3 creates the folder when it's
     * missing). Answers its id. For a Bot's own folder on a person's computer.
     */
    readonly ensureProject: (workspaceRoot: string, title: string) => Effect.Effect<string, T3Error>
    /** Models of every enabled provider, for the Bot's model picker. */
    readonly listModels: Effect.Effect<ReadonlyArray<T3Model>, T3Error>
    /**
     * The skills a person may call with `$name` in a project (or a folder T3 may not know yet), for the provider of
     * `model` (null: the project's default). Sorted by name.
     */
    readonly listSkills: (
      where: { readonly projectId: string } | { readonly folder: string },
      model: ModelSelection | null,
    ) => Effect.Effect<{ readonly cwd: string; readonly skills: ReadonlyArray<ListedSkill> }, T3Error>
    /** Puts an existing thread on the Bot's model (when set) and in its mode (or what stands in for it), changing only what differs. */
    readonly setRuntimeMode: (
      threadId: string,
      runtime: TurnRuntime,
      model: ModelSelection | null,
    ) => Effect.Effect<void, T3Error>
    /**
     * Returns the id of the message it sent; pass it to `followThread`. `titleSeed` is what T3 shows as the title until
     * it has written one from the message.
     */
    readonly sendMessage: (threadId: string, text: string, titleSeed?: string) => Effect.Effect<string, T3Error>
    /**
     * Events for the run that answers `messageId`. Ends after Completed, Failed or Stopped. A dropped
     * socket reconnects and replays from T3's snapshot; only a T3 that stays away fails the stream.
     */
    readonly followThread: (
      threadId: string,
      turnId: string,
      messageId: string,
      /** Pass the mapper of an earlier follow of this turn: T3 replays the thread, and only new events go out. */
      mapper?: TurnMapper,
    ) => Stream.Stream<TurnEvent, T3Error>
    /**
     * After the turn ended: events that carry only T3's generated title, until one arrives (or the
     * caller stops listening). Ends quietly if the socket drops: a lost title is not worth a retry loop.
     */
    readonly watchTitle: (threadId: string, mapper: TurnMapper) => Stream.Stream<TurnEvent>
    readonly respond: (
      threadId: string,
      requestId: string,
      decision: "accept" | "acceptAlways" | "decline",
    ) => Effect.Effect<void, T3Error>
    /** Answers a user_input_request. */
    readonly answer: (threadId: string, requestId: string, answers: Answers) => Effect.Effect<void, T3Error>
    readonly stop: (threadId: string) => Effect.Effect<void, T3Error>
    /**
     * The requests that the run answering `messageId` waits on now. Fails when T3 doesn't have that run.
     */
    readonly openRequests: (threadId: string, messageId: string) => Effect.Effect<ReadonlyArray<string>, T3Error>
    /** The MCP servers in T3's settings, by name, each as T3 has it. */
    readonly mcpServers: Effect.Effect<Readonly<Record<string, unknown>>, T3Error>
    /**
     * Adds, replaces or (null) removes MCP servers every agent in this T3 gets (T3 settings; the session needs
     * `providers:manage`).
     */
    readonly setMcpServers: (servers: Readonly<Record<string, T3McpServer | null>>) => Effect.Effect<void, T3Error>
    /**
     * Deletes a thread for good, if it is in a project whose folder `mayDelete`; one T3 doesn't have is fine. Answers that
     * folder when T3 has no other thread in it, else null.
     */
    readonly deleteThread: (
      threadId: string,
      mayDelete: (folder: string) => boolean,
    ) => Effect.Effect<string | null, T3Error>
    /** Not used by commands; lets the opt-in e2e tidy up the threads it made. */
    readonly archive: (threadId: string) => Effect.Effect<void, T3Error>
    /** Puts the tag on a thread or takes it off (T3 0.1.18 `thread.tag.set`); doing it twice changes nothing. */
    readonly tag: (threadId: string, tag: string, tagged: boolean) => Effect.Effect<void, T3Error>
    /**
     * Turns on T3's `hideTaggedThreads` and adds `tag` to `hiddenThreadTags`, keeping the tags there. Answers whether it
     * changed anything.
     */
    readonly hideTagged: (tag: string) => Effect.Effect<boolean, T3Error>
  }
>()("@nawah/connector/t3/T3Client") {
  static readonly layer = (config: T3Config) => Layer.succeed(T3Client, make(config))
}

const make = (config: T3Config): T3Client["Service"] => {
  const origin = config.url.replace(/\/+$/, "")
  let warnedNoMcp = false

  const mintTicket = Effect.tryPromise({
    try: async () => {
      const res = await fetch(`${origin}/api/auth/websocket-ticket/rpc`, {
        method: "POST",
        headers: { authorization: `Bearer ${config.token}` },
      })
      if (!res.ok)
        throw new Error(`T3 refused the connector session (HTTP ${res.status}). Run \`nawah-connector connect\` again.`)
      return Schema.decodeUnknownSync(T3TicketResult)(await res.json()).ticket
    },
    catch: toT3Error,
  })

  /** One socket per call: a drop only ever costs the call that was using it. */
  const connect = Effect.gen(function* () {
    const ticket = yield* mintTicket
    const wsUrl = `${origin.replace(/^http/, "ws")}/ws?orchestrationProtocol=${T3_PROTOCOL_VERSION}&wsTicket=${encodeURIComponent(ticket)}`
    const context = yield* Layer.build(
      RpcClient.layerProtocolSocket().pipe(
        Layer.provide(Socket.layerWebSocket(wsUrl)),
        Layer.provide(Socket.layerWebSocketConstructorGlobal),
        Layer.provide(RpcSerialization.layerJson),
      ),
    )
    return yield* RpcClient.make(T3Rpcs).pipe(Effect.provideContext(context))
  })

  const withClient = <A>(use: (client: Effect.Success<typeof connect>) => Effect.Effect<A, unknown>) =>
    Effect.scoped(Effect.flatMap(connect, use)).pipe(Effect.mapError(toT3Error))

  const dispatch = (command: T3Command) => withClient((c) => c[T3_METHODS.dispatchCommand](command)).pipe(Effect.asVoid)

  const shell = withClient((c) =>
    c[T3_METHODS.subscribeShell]({ requestCompletionMarker: true }).pipe(
      Stream.takeUntil((item) => item.kind === "synchronized"),
      Stream.runCollect,
    ),
  ).pipe(
    Effect.timeoutOrElse({
      duration: SHELL_TIMEOUT,
      orElse: () => Effect.fail(new T3Error({ message: "T3 did not answer the project list in time." })),
    }),
    Effect.map((items) => {
      // By id: T3 sends the projects whose folder has no git remote again, in a second snapshot with those alone.
      const projects = new Map<string, T3ProjectShell>()
      const threads = new Map<string, T3ThreadShell>()
      for (const item of items) {
        if (item.kind === "snapshot" && "snapshot" in item) {
          for (const p of item.snapshot.projects) projects.set(p.id, p)
          for (const t of item.snapshot.threads) threads.set(t.id, t)
        }
      }
      return { projects: [...projects.values()].filter((p) => !p.archivedAt), threads: [...threads.values()] }
    }),
  )

  const serverConfig = withClient((c) => c[T3_METHODS.getConfig]({}))

  /** The mode to run on the provider of `instanceId`; T3 would lower one it lacks without a word. */
  const effectiveMode = ({ mode, limit }: TurnRuntime, instanceId: string | undefined) =>
    mode === "approval-required" || instanceId === undefined
      ? Effect.succeed(mode)
      : Effect.map(serverConfig, (c) =>
          supportedMode(mode, c.providers.find((p) => p.instanceId === instanceId)?.supportedRuntimeModes, limit),
        )

  const pickModel = (project: T3ProjectShell, threads: ReadonlyArray<T3ThreadShell>): T3ModelSelection | undefined => {
    if (project.defaultModelSelection) return project.defaultModelSelection
    const newest = (list: ReadonlyArray<T3ThreadShell>) =>
      [...list].filter((t) => t.modelSelection).sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))[0]
        ?.modelSelection
    return newest(threads.filter((t) => t.projectId === project.id)) ?? newest(threads)
  }

  const subscribeThread = (threadId: string) =>
    Stream.unwrap(Effect.map(connect, (client) => client[T3_METHODS.subscribeThread]({ threadId })))

  return {
    listProjects: Effect.map(shell, ({ projects }) =>
      projects.map((p) => ({ id: p.id, name: p.title, path: p.workspaceRoot }) as T3Project),
    ),

    listModels: Effect.map(serverConfig, (c) =>
      c.providers
        .filter((p) => p.enabled)
        .flatMap((p) =>
          p.models.map((m): T3Model => ({
            selection: { instanceId: p.instanceId, model: m.slug },
            label: m.name,
            provider: p.displayName ?? p.driver,
            runtimeModes: p.supportedRuntimeModes?.length ? p.supportedRuntimeModes : RUNTIME_MODES,
          })),
        ),
    ),

    listSkills: Effect.fn("T3Client.listSkills")(function* (where, model) {
      const { projects, threads } = yield* shell
      const project = "projectId" in where ? projects.find((p) => p.id === where.projectId) : undefined
      if ("projectId" in where && !project) return yield* new T3Error({ message: "T3 doesn't know this project" })
      const cwd = project ? project.workspaceRoot : (where as { folder: string }).folder
      const config = yield* serverConfig
      const instanceId =
        model?.instanceId ??
        (project ? pickModel(project, threads)?.instanceId : undefined) ??
        config.providers.find((p) => p.enabled)?.instanceId
      if (instanceId === undefined) return { cwd, skills: [] }
      // A rescan of the folder finds the project's own skills; an older T3 has only the machine's in its config.
      const scanned = yield* withClient((c) =>
        c[T3_METHODS.refreshProviders]({ instanceId, cwd, workspaceSnapshotsOnDemand: true }),
      ).pipe(Effect.option)
      const fromScan =
        scanned._tag === "Some" ? scanned.value.providers.find((p) => p.instanceId === instanceId) : undefined
      const provider = fromScan ?? config.providers.find((p) => p.instanceId === instanceId)
      return { cwd, skills: skillsOf(provider, cwd) }
    }),

    ensureProject: Effect.fn("T3Client.ensureProject")(function* (workspaceRoot, title) {
      const { projects } = yield* shell
      const known = projects.find((p) => p.workspaceRoot === workspaceRoot)
      if (known) return known.id
      const projectId = newId("nawah-project")
      yield* withClient((c) =>
        c[T3_METHODS.mutateProject]({
          type: "project.create",
          commandId: newId("nawah-cmd"),
          projectId,
          title,
          workspaceRoot,
          createWorkspaceRootIfMissing: true,
        }),
      )
      return projectId
    }),

    setRuntimeMode: Effect.fn("T3Client.setRuntimeMode")(function* (threadId, runtime, model) {
      const { projects, threads } = yield* shell
      const thread = threads.find((t) => t.id === threadId)
      const current = thread?.modelSelection
      // Project default (null): the project's own default model; without one, the thread keeps its model.
      const target = model ?? projects.find((p) => p.id === thread?.projectId)?.defaultModelSelection ?? null
      if (target && (current?.instanceId !== target.instanceId || current.model !== target.model))
        yield* dispatch({
          type: "thread.model-selection.set",
          commandId: newId("nawah-cmd"),
          threadId,
          modelSelection: target,
        })
      const mode = yield* effectiveMode(runtime, (target ?? current)?.instanceId)
      if (thread?.runtimeMode === mode) return
      // Never sent on in the old mode: that could be more than this turn may do.
      yield* Effect.suspend(() =>
        dispatch({ type: "thread.runtime-mode.set", commandId: newId("nawah-cmd"), threadId, runtimeMode: mode }),
      ).pipe(
        Effect.retry(MODE_RETRY),
        Effect.mapError(() => new T3Error({ message: MODE_REFUSED })),
      )
    }),

    createThread: Effect.fn("T3Client.createThread")(function* (projectId, label, runtime, model) {
      const { projects, threads } = yield* shell
      const project = projects.find((p) => p.id === projectId)
      if (!project) return yield* new T3Error({ message: `T3 has no project ${projectId}.` })
      const modelSelection = model ?? pickModel(project, threads)
      if (!modelSelection)
        return yield* new T3Error({
          message: `Project "${project.title}" has no default model in T3 and no thread to copy one from. Start one thread in it first.`,
        })
      const threadId = newId("nawah")
      const mode = yield* effectiveMode(runtime, modelSelection.instanceId)
      yield* dispatch({
        type: "thread.create",
        commandId: newId("nawah-cmd"),
        createdBy: "agent",
        creationSource: "server",
        threadId,
        projectId,
        // T3 replaces a title that ends in " thread <n>" (its placeholder rule) with a generated one.
        title: `${label} thread 1`,
        modelSelection,
        runtimeMode: mode,
        interactionMode: "default",
        branch: null,
        worktreePath: null,
      })
      return threadId
    }),

    sendMessage: Effect.fn("T3Client.sendMessage")(function* (threadId, text, titleSeed) {
      const viaMcp = config.threadSend
        ? yield* config.threadSend(threadId, text).pipe(
            Effect.catchTag("ThreadSendUnavailable", (e) => {
              const warn = !warnedNoMcp
              warnedNoMcp = true
              return (
                warn ? Effect.logWarning(`${e.message} Messages go to T3 as typed by its user.`) : Effect.void
              ).pipe(Effect.as(null))
            }),
            Effect.mapError((e) => new T3Error({ message: e.message })),
          )
        : null
      if (viaMcp !== null) {
        // A message.dispatch carries the seed; T3 names a thread from an MCP message only when asked to. A lost title is
        // not worth failing the turn.
        if (titleSeed)
          yield* dispatch({
            type: "thread.metadata.update",
            commandId: newId("nawah-cmd"),
            threadId,
            title: titleSeed,
            regenerateTitle: true,
          }).pipe(Effect.ignore)
        return viaMcp
      }
      const messageId = newId("nawah-msg")
      yield* dispatch({
        type: "message.dispatch",
        commandId: newId("nawah-cmd"),
        createdBy: "agent",
        creationSource: "server",
        threadId,
        messageId,
        text,
        ...(titleSeed ? { titleSeed } : {}),
        attachments: [],
        dispatchMode: { type: "start_immediately" },
      })
      return messageId
    }),

    followThread: (threadId, turnId, messageId, existing) =>
      Stream.unwrap(
        Effect.sync(() => {
          const mapper = existing ?? makeTurnMapper(turnId, messageId)
          const attempt = (n: number): Stream.Stream<TurnEvent, T3Error> => {
            // An attempt that delivered events was healthy: its drop starts the retry count over.
            let progressed = false
            return subscribeThread(threadId).pipe(
              Stream.mapError(toT3Error),
              Stream.flatMap((item) => {
                const out = mapper.push(item)
                if (out.length > 0) progressed = true
                return Stream.fromIterable(out)
              }),
              // A question Nawah can't read leaves T3 waiting forever: stop the thread before reporting.
              Stream.tap((e) =>
                e._tag === "Failed" && mapper.stuck()
                  ? dispatch({ type: "thread.stop", commandId: newId("nawah-cmd"), threadId }).pipe(Effect.ignore)
                  : Effect.void,
              ),
              Stream.takeUntil((e) => e._tag === "Completed" || e._tag === "Failed" || e._tag === "Stopped"),
              // The server closing the stream before the run ended is a drop too.
              Stream.concat(
                Stream.suspend(() =>
                  mapper.done() ? Stream.empty : Stream.fail(new T3Error({ message: "T3 closed the thread stream." })),
                ),
              ),
              Stream.catch((error) => {
                const failures = progressed ? 0 : n
                return failures >= FOLLOW_RETRIES
                  ? Stream.fail(error)
                  : Stream.fromEffect(Effect.sleep(backoff(failures))).pipe(Stream.flatMap(() => attempt(failures + 1)))
              }),
            )
          }
          return attempt(0)
        }),
      ),

    watchTitle: (threadId, mapper) =>
      subscribeThread(threadId).pipe(
        Stream.flatMap((item) => Stream.fromIterable(mapper.push(item))),
        Stream.takeUntil((e) => e._tag === "ThreadTitled"),
        Stream.catch(() => Stream.empty),
      ),

    respond: (threadId, requestId, decision) =>
      dispatch({ type: "runtime-request.respond", commandId: newId("nawah-cmd"), threadId, requestId, decision }),

    answer: (threadId, requestId, answers) =>
      dispatch({ type: "runtime-request.respond", commandId: newId("nawah-cmd"), threadId, requestId, answers }),

    stop: (threadId) => dispatch({ type: "thread.stop", commandId: newId("nawah-cmd"), threadId }),

    openRequests: Effect.fn("T3Client.openRequests")(function* (threadId, messageId) {
      const [snapshot] = yield* subscribeThread(threadId).pipe(
        Stream.filter((item) => item.kind === "snapshot" && "projection" in item),
        Stream.take(1),
        Stream.runCollect,
        Effect.scoped,
        Effect.mapError(toT3Error),
        Effect.timeoutOrElse({
          duration: SHELL_TIMEOUT,
          orElse: () => Effect.fail(new T3Error({ message: "T3 did not answer the thread in time." })),
        }),
      )
      const open = snapshot && "projection" in snapshot ? openRequestsOf(snapshot.projection, messageId) : null
      return open ?? (yield* new T3Error({ message: "T3 doesn't have this turn any more." }))
    }),

    mcpServers: withClient((c) => c[T3_METHODS.getSettings]({})).pipe(Effect.map((s) => s.mcpServers ?? {})),
    setMcpServers: (servers) =>
      withClient((c) => c[T3_METHODS.updateSettings]({ patch: { mcpServers: servers }, sparseResult: true })).pipe(
        Effect.asVoid,
      ),
    deleteThread: Effect.fnUntraced(function* (threadId, mayDelete) {
      const { projects, threads } = yield* shell
      const thread = threads.find((t) => t.id === threadId)
      if (!thread) return null
      const folder = projects.find((p) => p.id === thread.projectId)?.workspaceRoot
      if (folder === undefined || !mayDelete(folder))
        return yield* new T3Error({ message: "This T3 thread isn't a Bot summary's." })
      yield* dispatch({ type: "thread.delete", commandId: newId("nawah-cmd"), threadId })
      return threads.some((t) => t.id !== threadId && t.projectId === thread.projectId) ? null : folder
    }),
    archive: (threadId) => dispatch({ type: "thread.archive", commandId: newId("nawah-cmd"), threadId }),
    tag: (threadId, tag, tagged) =>
      dispatch({ type: "thread.tag.set", commandId: newId("nawah-cmd"), threadId, tag, tagged }),
    hideTagged: Effect.fnUntraced(function* (tag) {
      const settings = yield* withClient((c) => c[T3_METHODS.getSettings]({}))
      const tags = settings.hiddenThreadTags ?? []
      if (settings.hideTaggedThreads === true && tags.includes(tag)) return false
      yield* withClient((c) =>
        c[T3_METHODS.updateSettings]({
          patch: { hideTaggedThreads: true, hiddenThreadTags: tags.includes(tag) ? tags : [...tags, tag] },
          sparseResult: true,
        }),
      )
      return true
    }),
  }
}
