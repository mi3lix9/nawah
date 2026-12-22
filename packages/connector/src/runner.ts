import { Duration, Effect, Fiber, Stream } from "effect"
import type { CommandResult, ConnectorCommand, TurnEvent } from "@nawah/contracts"
import { botFolder, defaultBotsRoot, promptWithRecipe, writeBotFolder } from "./recipe.ts"
import { makeTurnMapper, type TurnMapper } from "./t3/mapEvents.ts"
import { T3Client } from "./t3/T3Client.ts"

/** What the runner needs from the Nawah side: the two connector → server calls. */
export interface NawahSink {
  readonly result: (result: CommandResult) => Effect.Effect<void, unknown>
  readonly turnEvent: (event: TurnEvent) => Effect.Effect<void, unknown>
}

const message = (e: unknown) =>
  typeof e === "object" && e !== null && "message" in e ? String((e as { message: unknown }).message) : String(e)

/** What the connector remembers about a turn it started, across Nawah sessions. */
export interface TurnRecord {
  readonly threadId: string
  readonly messageId: string
  /**
   * Remembers what was already sent, so a resumed follow emits only new events. Set to null once the
   * end of the turn (or its failure) reached Nawah: the turn is done and its text is let go.
   */
  mapper: TurnMapper | null
}
export type Turns = Map<string, TurnRecord>

/** T3 names a thread in parallel with the run (up to ~45 s, its INITIAL_TITLE_TIMEOUT): listen this long after the turn. */
const TITLE_WATCH = Duration.seconds(60)

/**
 * Handles server commands for one Nawah session. Every command gets exactly one `result`;
 * each StartTurn also starts one follower fiber that streams that turn's events. Followers live in
 * the caller's scope, so they end with the session. `turns` outlives sessions: a StartTurn replayed
 * after a reconnect is answered with the same thread, never dispatched again, and its turn is followed
 * again if the earlier session's follower did not finish it.
 * A done turn keeps only its ids (a few dozen bytes) until the connector restarts.
 */
export const makeRunner = (
  turns: Turns = new Map(),
  titleWatch: Duration.Input = TITLE_WATCH,
  /** Where the Bots with a folder of their own on this computer live. */
  botsRoot: string = defaultBotsRoot(),
) =>
  Effect.gen(function* () {
    const t3 = yield* T3Client
    const scope = yield* Effect.scope
    const live = new Set<string>()
    /** One title watcher per T3 thread; a newer one replaces the older. */
    const watching = new Map<string, Fiber.Fiber<void>>()

    const watchTitle = (threadId: string, mapper: TurnMapper, sink: NawahSink) =>
      Effect.gen(function* () {
        if (mapper.titled()) return
        const older = watching.get(threadId)
        if (older) yield* Fiber.interrupt(older)
        const fiber = yield* t3.watchTitle(threadId, mapper).pipe(
          Stream.runForEach((e) => sink.turnEvent(e).pipe(Effect.tap(() => Effect.sync(() => mapper.delivered(e))))),
          Effect.timeout(titleWatch),
          Effect.ignore,
          Effect.ensuring(Effect.sync(() => void (watching.get(threadId) === fiber && watching.delete(threadId)))),
          Effect.forkIn(scope),
        )
        watching.set(threadId, fiber)
      })

    const follow = (turnId: string, record: TurnRecord, mapper: TurnMapper, sink: NawahSink) => {
      live.add(turnId)
      // What the last session's socket swallowed goes out again.
      mapper.forgetUndelivered()
      return t3.followThread(record.threadId, turnId, record.messageId, mapper).pipe(
        // T3 stayed away: tell Nawah so the turn does not hang open. A Nawah send error is not caught here.
        Stream.catch((error) =>
          Stream.succeed<TurnEvent>({ _tag: "Failed", turnId: turnId as never, reason: message(error) }),
        ),
        Stream.runForEach((e) => sink.turnEvent(e).pipe(Effect.tap(() => Effect.sync(() => mapper.delivered(e))))),
        // Only a turn whose end reached Nawah is done; if the socket went first, a replay follows it again.
        Effect.tap(() => Effect.sync(() => void (record.mapper = null))),
        Effect.tap(() => watchTitle(record.threadId, mapper, sink)),
        Effect.ignore,
        Effect.ensuring(Effect.sync(() => live.delete(turnId))),
        Effect.forkIn(scope),
      )
    }

    const startTurn = (cmd: Extract<ConnectorCommand, { _tag: "StartTurn" }>, sink: NawahSink) =>
      Effect.gen(function* () {
        const known = turns.get(cmd.turnId)
        if (known !== undefined) {
          if (known.mapper !== null && !live.has(cmd.turnId)) yield* follow(cmd.turnId, known, known.mapper, sink)
          return {
            commandId: cmd.commandId,
            ok: true,
            error: null,
            t3ThreadId: known.threadId as never,
          } satisfies CommandResult
        }
        let threadId: string | null = cmd.t3ThreadId
        const outcome = yield* Effect.gen(function* () {
          // The Bot's own folder: the recipe is its files, written when the version changed; T3 learns the folder once.
          const ownFolder = Effect.gen(function* () {
            if (!cmd.botHandle) return yield* Effect.fail(new Error("StartTurn names neither a project nor a Bot"))
            const handle = cmd.botHandle
            const dir = yield* Effect.try({ try: () => botFolder(botsRoot, handle), catch: (e) => e })
            yield* Effect.tryPromise({ try: () => writeBotFolder(dir, cmd.recipe), catch: (e) => e })
            return yield* t3.ensureProject(dir, handle)
          })
          const projectId: string = cmd.projectId ?? (yield* ownFolder)
          // A project the person picked is never written to: the recipe leads the first message of a new T3 thread.
          const text = cmd.projectId !== null && threadId === null ? promptWithRecipe(cmd.recipe, cmd.text) : cmd.text
          // The Bot's model is only a preference: used when this computer has it, else T3's own default.
          const preferred = cmd.model === null ? (cmd.preferModel ?? null) : null
          const model =
            preferred === null
              ? cmd.model
              : (yield* t3.listModels).some(
                    (m) => m.selection.instanceId === preferred.instanceId && m.selection.model === preferred.model,
                  )
                ? preferred
                : null
          if (threadId === null)
            threadId = yield* t3.createThread(projectId, cmd.title, cmd.runtimeMode, model, cmd.maxRuntimeMode)
          else yield* t3.setRuntimeMode(threadId, cmd.runtimeMode, model, cmd.maxRuntimeMode)
          const messageId = yield* t3.sendMessage(threadId, text, cmd.titleSeed)
          const mapper = makeTurnMapper(cmd.turnId, messageId)
          const record: TurnRecord = { threadId, messageId, mapper }
          turns.set(cmd.turnId, record)
          yield* follow(cmd.turnId, record, mapper, sink)
          return {
            commandId: cmd.commandId,
            ok: true,
            error: null,
            t3ThreadId: threadId as never,
          } satisfies CommandResult
        }).pipe(
          Effect.catch((e) =>
            Effect.succeed({
              commandId: cmd.commandId,
              ok: false,
              error: message(e),
              // A created thread is reported even when the first message failed, so a retry reuses it.
              ...(threadId === null ? {} : { t3ThreadId: threadId as never }),
            } satisfies CommandResult),
          ),
        )
        return outcome
      })

    const execute = (cmd: ConnectorCommand, sink: NawahSink): Effect.Effect<CommandResult> => {
      const ok = { commandId: cmd.commandId, ok: true, error: null } as const
      const failed = (e: unknown): CommandResult => ({ commandId: cmd.commandId, ok: false, error: message(e) })
      switch (cmd._tag) {
        case "ListProjects":
          return t3.listProjects.pipe(
            Effect.map((projects): CommandResult => ({ ...ok, projects })),
            Effect.catch((e) => Effect.succeed(failed(e))),
          )
        case "ListModels":
          return t3.listModels.pipe(
            Effect.map((models): CommandResult => ({ ...ok, models })),
            Effect.catch((e) => Effect.succeed(failed(e))),
          )
        case "ListSkills":
          return Effect.gen(function* () {
            // The Bot's own folder is looked at, not made: a Bot that never ran here has only the machine's skills.
            const where =
              cmd.projectId !== null ? { projectId: cmd.projectId } : { folder: botFolder(botsRoot, cmd.botHandle) }
            return yield* t3.listSkills(where, cmd.model)
          }).pipe(
            Effect.map((skills): CommandResult => ({ ...ok, skills: [...skills] })),
            Effect.catch((e) => Effect.succeed(failed(e))),
          )
        case "StartTurn":
          return startTurn(cmd, sink)
        case "Respond":
          return t3.respond(cmd.t3ThreadId, cmd.requestId, cmd.decision).pipe(
            Effect.as<CommandResult>(ok),
            Effect.catch((e) => Effect.succeed(failed(e))),
          )
        case "Answer":
          return t3.answer(cmd.t3ThreadId, cmd.requestId, cmd.answers).pipe(
            Effect.as<CommandResult>(ok),
            Effect.catch((e) => Effect.succeed(failed(e))),
          )
        case "Stop":
          return t3.stop(cmd.t3ThreadId).pipe(
            Effect.as<CommandResult>(ok),
            Effect.catch((e) => Effect.succeed(failed(e))),
          )
      }
    }

    return {
      /** Runs the command and sends its one result. Never fails: a send error means the socket is gone. */
      handle: (cmd: ConnectorCommand, sink: NawahSink): Effect.Effect<void> =>
        execute(cmd, sink).pipe(Effect.flatMap(sink.result), Effect.ignore),
    }
  })
