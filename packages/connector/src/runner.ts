import { Effect, Stream } from "effect"
import type { CommandResult, ConnectorCommand, TurnEvent } from "@nawah/contracts"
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
  /** Remembers what was already sent, so a resumed follow emits only new events. */
  readonly mapper: TurnMapper
  /** True once the end of the turn (or its failure) reached Nawah. */
  done: boolean
}
export type Turns = Map<string, TurnRecord>

/**
 * Handles server commands for one Nawah session. Every command gets exactly one `result`;
 * each StartTurn also starts one follower fiber that streams that turn's events. Followers live in
 * the caller's scope, so they end with the session. `turns` outlives sessions: a StartTurn replayed
 * after a reconnect is answered with the same thread, never dispatched again, and its turn is followed
 * again if the earlier session's follower did not finish it.
 * shortcut: `turns` is never pruned, one small record per turn until the connector restarts.
 */
export const makeRunner = (turns: Turns = new Map()) =>
  Effect.gen(function* () {
    const t3 = yield* T3Client
    const scope = yield* Effect.scope
    const live = new Set<string>()

    const follow = (turnId: string, record: TurnRecord, sink: NawahSink) => {
      live.add(turnId)
      return t3.followThread(record.threadId, turnId, record.messageId, record.mapper).pipe(
        Stream.runForEach(sink.turnEvent),
        Effect.catch((error) =>
          // T3 stayed away: tell Nawah so the turn does not hang open.
          sink.turnEvent({ _tag: "Failed", turnId: turnId as never, reason: message(error) }),
        ),
        // Only a turn whose end reached Nawah is done; if the socket went first, a replay follows it again.
        Effect.tap(() => Effect.sync(() => void (record.done = true))),
        Effect.ignore,
        Effect.ensuring(Effect.sync(() => live.delete(turnId))),
        Effect.forkIn(scope),
      )
    }

    const startTurn = (cmd: Extract<ConnectorCommand, { _tag: "StartTurn" }>, sink: NawahSink) =>
      Effect.gen(function* () {
        const known = turns.get(cmd.turnId)
        if (known !== undefined) {
          if (!known.done && !live.has(cmd.turnId)) yield* follow(cmd.turnId, known, sink)
          return {
            commandId: cmd.commandId,
            ok: true,
            error: null,
            t3ThreadId: known.threadId as never,
          } satisfies CommandResult
        }
        let threadId: string | null = cmd.t3ThreadId
        const outcome = yield* Effect.gen(function* () {
          threadId ??= yield* t3.createThread(cmd.projectId, cmd.title)
          const messageId = yield* t3.sendMessage(threadId, cmd.text)
          const record: TurnRecord = { threadId, messageId, mapper: makeTurnMapper(cmd.turnId, messageId), done: false }
          turns.set(cmd.turnId, record)
          yield* follow(cmd.turnId, record, sink)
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
        case "StartTurn":
          return startTurn(cmd, sink)
        case "Respond":
          return t3.respond(cmd.t3ThreadId, cmd.requestId, cmd.decision).pipe(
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
