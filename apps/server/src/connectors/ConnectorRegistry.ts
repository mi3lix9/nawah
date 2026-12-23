import {
  ConnectorOffline,
  ConnectorRevoked,
  type CommandId,
  type CommandResult,
  type ConnectorCommand,
  type ConnectorId,
} from "@nawah/contracts"
import { Cause, Context, Deferred, Duration, Effect, Layer, Queue, Schema } from "effect"

export class CommandTimeout extends Schema.TaggedError<CommandTimeout>()("CommandTimeout", {}) {}

export interface ConnectorSession {
  readonly connectorId: ConnectorId
  /** Commands for this socket's `connector.commands` stream. */
  readonly queue: Queue.Queue<ConnectorCommand, ConnectorRevoked | Cause.Done>
  readonly pending: Map<string, Deferred.Deferred<CommandResult, ConnectorOffline>>
}

/**
 * The connectors that are online right now, in this process (the server is one Cluster runner in v0).
 * A command goes into the connector's queue and its answer comes back through `complete`.
 */
export class ConnectorRegistry extends Context.Service<
  ConnectorRegistry,
  {
    /** A connector said hello. A session it already had is replaced; a revoked connector is refused. */
    register(connectorId: ConnectorId): Effect.Effect<ConnectorSession, ConnectorRevoked>
    /** The socket closed. True when this was the connector's current session, i.e. it just went offline. */
    unregister(session: ConnectorSession): Effect.Effect<boolean>
    isOnline(connectorId: ConnectorId): Effect.Effect<boolean>
    /** Every connector that is online now. */
    readonly online: Effect.Effect<ReadonlyArray<ConnectorId>>
    /** False once the session was replaced, closed or revoked. */
    isCurrent(session: ConnectorSession): Effect.Effect<boolean>
    /** Queues the command and waits for its one result. Offline connectors fail at once. */
    send(
      connectorId: ConnectorId,
      build: (commandId: CommandId) => ConnectorCommand,
      timeout?: Duration.Input,
    ): Effect.Effect<CommandResult, ConnectorOffline | CommandTimeout>
    /** A result from the socket that owns `session`; answers for other commands are dropped. */
    complete(session: ConnectorSession, result: CommandResult): Effect.Effect<void>
    /** Ends the connector's session: its command stream fails with `ConnectorRevoked`. */
    revoke(connectorId: ConnectorId): Effect.Effect<void>
    /** Closes the connector's sockets without revoking it: it dials again later, and its token decides. */
    disconnect(connectorId: ConnectorId): Effect.Effect<void>
    /** Completes on `disconnect`; the socket route ends the socket then. */
    disconnected(connectorId: ConnectorId): Effect.Effect<void>
  }
>()("@nawah/server/connectors/ConnectorRegistry") {
  static readonly layer = Layer.sync(ConnectorRegistry, () => {
    const sessions = new Map<string, ConnectorSession>()
    const revoked = new Set<string>()
    /** Open sockets, by connector. */
    const sockets = new Map<string, Set<Deferred.Deferred<void>>>()

    const failPending = (session: ConnectorSession) =>
      Effect.forEach(
        [...session.pending.values()],
        (d) => Deferred.fail(d, new ConnectorOffline({ connectorId: session.connectorId })),
        { discard: true },
      )

    return ConnectorRegistry.of({
      register: Effect.fn("ConnectorRegistry.register")(function* (connectorId) {
        if (revoked.has(connectorId)) return yield* new ConnectorRevoked()
        const old = sessions.get(connectorId)
        if (old) {
          yield* failPending(old)
          yield* Queue.end(old.queue)
        }
        const session: ConnectorSession = {
          connectorId,
          queue: yield* Queue.unbounded<ConnectorCommand, ConnectorRevoked | Cause.Done>(),
          pending: new Map(),
        }
        sessions.set(connectorId, session)
        return session
      }),
      unregister: Effect.fn("ConnectorRegistry.unregister")(function* (session) {
        if (sessions.get(session.connectorId) !== session) return false
        sessions.delete(session.connectorId)
        yield* failPending(session)
        return true
      }),
      isOnline: (connectorId) => Effect.sync(() => sessions.has(connectorId)),
      online: Effect.sync(() => [...sessions.values()].map((s) => s.connectorId)),
      isCurrent: (session) => Effect.sync(() => sessions.get(session.connectorId) === session),
      send: Effect.fn("ConnectorRegistry.send")(function* (connectorId, build, timeout = "30 seconds") {
        const session = sessions.get(connectorId)
        if (!session) return yield* new ConnectorOffline({ connectorId })
        const commandId = crypto.randomUUID() as CommandId
        const answer = yield* Deferred.make<CommandResult, ConnectorOffline>()
        session.pending.set(commandId, answer)
        yield* Queue.offer(session.queue, build(commandId))
        return yield* Deferred.await(answer).pipe(
          Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail(new CommandTimeout()) }),
          Effect.ensuring(Effect.sync(() => void session.pending.delete(commandId))),
        )
      }),
      complete: (session, result) =>
        Effect.suspend(() => {
          const answer = session.pending.get(result.commandId)
          if (!answer) return Effect.void
          session.pending.delete(result.commandId)
          return Deferred.succeed(answer, result).pipe(Effect.asVoid)
        }),
      revoke: Effect.fn("ConnectorRegistry.revoke")(function* (connectorId) {
        revoked.add(connectorId)
        const session = sessions.get(connectorId)
        if (!session) return
        sessions.delete(connectorId)
        yield* failPending(session)
        yield* Queue.fail(session.queue, new ConnectorRevoked())
      }),
      disconnect: (connectorId) =>
        Effect.suspend(() =>
          Effect.forEach([...(sockets.get(connectorId) ?? [])], (d) => Deferred.succeed(d, undefined), {
            discard: true,
          }),
        ),
      disconnected: (connectorId) =>
        Effect.suspend(() => {
          const closed = Deferred.makeUnsafe<void>()
          const open = sockets.get(connectorId) ?? new Set()
          sockets.set(connectorId, open.add(closed))
          return Deferred.await(closed).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                open.delete(closed)
                if (open.size === 0) sockets.delete(connectorId)
              }),
            ),
          )
        }),
    })
  })
}
