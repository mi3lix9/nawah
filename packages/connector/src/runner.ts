import { Effect, Stream } from "effect"
import type { CommandResult, ConnectorCommand, TurnEvent } from "@nawah/contracts"
import { T3Client } from "./t3/T3Client.ts"

/** What the runner needs from the Nawah side: the two connector → server calls. */
export interface NawahSink {
  readonly result: (result: CommandResult) => Effect.Effect<void, unknown>
  readonly turnEvent: (event: TurnEvent) => Effect.Effect<void, unknown>
}

const message = (e: unknown) =>
  typeof e === "object" && e !== null && "message" in e ? String((e as { message: unknown }).message) : String(e)

/**
 * Handles server commands for one Nawah session. Every command gets exactly one `result`;
 * each StartTurn also starts one follower fiber that streams that turn's events. Followers live in
 * the caller's scope, so they end with the session. A repeated StartTurn (replay after a
 * reconnect) for a turn already being followed is answered with the same thread and not followed twice.
 */
export const makeRunner = Effect.gen(function* () {
  const t3 = yield* T3Client
  const scope = yield* Effect.scope
  const following = new Map<string, string>()

  const follow = (turnId: string, threadId: string, messageId: string, sink: NawahSink) =>
    t3.followThread(threadId, turnId, messageId).pipe(
      Stream.runForEach(sink.turnEvent),
      Effect.catch((error) =>
        // T3 stayed away: tell Nawah so the turn does not hang open. If Nawah is gone too there is nobody to tell.
        sink.turnEvent({ _tag: "Failed", turnId: turnId as never, reason: message(error) }).pipe(Effect.ignore),
      ),
      Effect.ensuring(Effect.sync(() => following.delete(turnId))),
      Effect.forkIn(scope),
    )

  const startTurn = (cmd: Extract<ConnectorCommand, { _tag: "StartTurn" }>, sink: NawahSink) =>
    Effect.gen(function* () {
      const known = following.get(cmd.turnId)
      if (known !== undefined)
        return { commandId: cmd.commandId, ok: true, error: null, t3ThreadId: known as never } satisfies CommandResult
      let threadId: string | null = cmd.t3ThreadId
      const outcome = yield* Effect.gen(function* () {
        threadId ??= yield* t3.createThread(cmd.projectId, cmd.title)
        const messageId = yield* t3.sendMessage(threadId, cmd.text)
        following.set(cmd.turnId, threadId)
        yield* follow(cmd.turnId, threadId, messageId, sink)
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
