// The real backend: email + password over HTTP, then NawahRpcs over a WebSocket
// opened with a one-use ticket. A fresh ticket is fetched for every (re)connect.
import { ApiError, NawahRpcs, SessionResponse, TicketResponse } from "@nawah/contracts"
import { Duration, Effect, Exit, Layer, Option, Schedule, Schema, Scope, Stream, SynchronizedRef } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import { AuthFailed, type Call, NawahClient, type NawahClientShape, Offline, type LiveSignal } from "./NawahClient.ts"
import { readToken, writeToken } from "./session.ts"

const ErrorBody = Schema.Struct({ message: Schema.optional(Schema.String) })

const post = (url: string, body: unknown, token: string | null) =>
  Effect.tryPromise({
    try: () =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body ?? {}),
      }),
    catch: () => new AuthFailed({ message: "Can't reach the Nawah server." }),
  })

const readJson =
  <S extends Schema.Top>(schema: S) =>
  (res: Response) =>
    Effect.gen(function* () {
      const json = yield* Effect.tryPromise({
        try: () => (res.status === 204 ? Promise.resolve({}) : res.json()),
        catch: () => new AuthFailed({ message: `The server answered ${res.status}.` }),
      })
      if (!res.ok) {
        const body = Schema.decodeUnknownOption(ErrorBody)(json)
        return yield* new AuthFailed({
          message: Option.flatMap(body, (b) => Option.fromNullishOr(b.message)).pipe(
            Option.getOrElse(() =>
              res.status === 401 ? "Wrong email or password." : `The server answered ${res.status}.`,
            ),
          ),
        })
      }
      return yield* Schema.decodeUnknownEffect(schema)(json).pipe(
        Effect.mapError(() => new AuthFailed({ message: "The server sent something unexpected." })),
      )
    })

const wsUrl = (base: string) => base.replace(/^http/, "ws")

export const layerReal = (baseUrl: string) =>
  Layer.effect(
    NawahClient,
    Effect.gen(function* () {
      const api = (path: string) => `${baseUrl}/api/auth/${path}`
      type Client = Effect.Success<ReturnType<typeof makeClient>>
      const current = yield* SynchronizedRef.make(Option.none<{ client: Client; scope: Scope.Closeable }>())

      const ticket = Effect.suspend(() => post(api("ws-ticket"), {}, readToken())).pipe(
        Effect.flatMap(readJson(TicketResponse)),
        Effect.map(({ ticket }) => `${wsUrl(baseUrl)}/rpc?ticket=${encodeURIComponent(ticket)}`),
        Effect.orDie,
      )

      const protocol = RpcClient.layerProtocolSocket({ retryTransientErrors: true }).pipe(
        Layer.provide([
          Socket.layerWebSocket(ticket).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
          RpcSerialization.layerJson,
        ]),
      )

      // The protocol (and its socket) must live in the client's scope: `Effect.provide`
      // would close it as soon as `RpcClient.make` returns, and the socket would never open.
      const makeClient = (scope: Scope.Scope) =>
        Effect.gen(function* () {
          const ctx = yield* Layer.buildWithScope(protocol, scope)
          return yield* RpcClient.make(NawahRpcs, { flatten: true }).pipe(
            Effect.provideContext(ctx),
            Scope.provide(scope),
          )
        })

      const client = SynchronizedRef.modifyEffect(current, (state) =>
        Option.match(state, {
          onSome: (s) => Effect.succeed([s.client, state] as const),
          onNone: () =>
            Effect.gen(function* () {
              const scope = yield* Scope.make()
              const c = yield* makeClient(scope)
              return [c, Option.some({ client: c, scope })] as const
            }),
        }),
      )

      const drop = SynchronizedRef.updateEffect(current, (state) =>
        Option.match(state, {
          onNone: () => Effect.succeed(state),
          onSome: (s) => Scope.close(s.scope, Exit.void).pipe(Effect.as(Option.none())),
        }),
      )

      const isApiError = Schema.is(ApiError)
      const call = ((tag: string, payload: unknown) =>
        client.pipe(
          Effect.flatMap((c) =>
            (c as unknown as (t: string, p: unknown) => Effect.Effect<unknown, unknown>)(tag, payload),
          ),
          Effect.mapError((e) => (isApiError(e) ? e : new Offline({ message: "Lost the connection. Retrying…" }))),
        )) as unknown as Call

      const session = (path: string, body: unknown) =>
        post(api(path), body, null).pipe(
          Effect.flatMap(readJson(SessionResponse)),
          Effect.tap((s) => Effect.sync(() => writeToken(s.token))),
          Effect.tap(() => drop),
          Effect.map((s) => s.person),
        )

      const once = Stream.unwrap(client.pipe(Effect.map((c) => c("events.subscribe", undefined)))).pipe(
        Stream.map((event): LiveSignal => ({ _tag: "Event", event })),
        Stream.prepend([{ _tag: "Connected" } as const]),
      )

      const live: Stream.Stream<LiveSignal> = once.pipe(
        Stream.catchCause(() =>
          Stream.concat(
            Stream.make({ _tag: "Disconnected" } as const),
            Stream.fromEffect(drop.pipe(Effect.andThen(Effect.fail("retry")))),
          ),
        ),
        Stream.retry(
          Schedule.exponential("1 second").pipe(
            Schedule.modifyDelay(({ duration }) => Effect.succeed(Duration.min(duration, Duration.seconds(30)))),
            Schedule.jittered,
          ),
        ),
        Stream.orDie,
      )

      return {
        mode: "real",
        serverUrl: baseUrl,
        restore: Effect.suspend(() => {
          const token = readToken()
          if (!token) return Effect.succeed(null)
          return call("me.get", {}).pipe(
            Effect.map((me) => me.person),
            Effect.catch(() => Effect.sync(() => (writeToken(null), null))),
          )
        }),
        signIn: (input) => session("sign-in", input),
        signUp: (input) => session("sign-up", input),
        signOut: Effect.suspend(() => post(api("sign-out"), {}, readToken())).pipe(
          Effect.ignore,
          Effect.andThen(Effect.sync(() => writeToken(null))),
          Effect.andThen(drop),
        ),
        call,
        live,
      } satisfies NawahClientShape
    }),
  )
