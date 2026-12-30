// The real backend: email + password over HTTP, then NawahRpcs over a WebSocket
// opened with a one-use ticket. A fresh ticket is fetched for every (re)connect.
import { ticketCache, uploadMedia } from "./media.ts"
import { tClient } from "./messages.ts"
import {
  AgentRpcs,
  ApiError,
  ChatRpcs,
  BannedAnswer,
  ConsentRpcs,
  MyDecision,
  ReportRpcs,
  InviteCard,
  NawahRpcs,
  PageMeta,
  personInvitePath,
  PolicyDoc,
  ServerInfo,
  SessionResponse,
  SummariesRule,
  PushRpcs,
  SummaryRpcs,
  TicketResponse,
  Unauthenticated,
} from "@nawah/contracts"
import {
  Deferred,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Ref,
  Schedule,
  Schema,
  Scope,
  Stream,
  SynchronizedRef,
} from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import {
  AuthFailed,
  type Call,
  SignUpField,
  type ClientFailure,
  guardSummaries,
  NawahClient,
  type NawahClientShape,
  Offline,
  ServerOutdated,
  type LiveSignal,
  type SummarySignal,
  type TokenStore,
} from "./NawahClient.ts"
import { authFailed } from "./authWords.ts"

const ErrorBody = Schema.Struct({
  message: Schema.optional(Schema.String),
  field: Schema.optional(SignUpField),
  ban: Schema.optional(MyDecision),
})

const post = (url: string, body: unknown, token: string | null) =>
  Effect.tryPromise({
    try: () =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body ?? {}),
      }),
    catch: () => new AuthFailed({ message: tClient("auth.err.unreachable"), code: "unreachable" }),
  })

const readJson =
  <S extends Schema.Top>(schema: S) =>
  (res: Response) =>
    Effect.gen(function* () {
      const json = yield* Effect.tryPromise({
        try: () => (res.status === 204 ? Promise.resolve({}) : res.json()),
        catch: () => authFailed({ message: null, status: res.status }),
      })
      if (!res.ok) {
        const body = Option.getOrUndefined(Schema.decodeUnknownOption(ErrorBody)(json))
        return yield* authFailed({
          message: body?.message ?? null,
          status: res.status,
          field: body?.field,
          ban: body?.ban,
        })
      }
      return yield* Schema.decodeUnknownEffect(schema)(json).pipe(
        Effect.mapError(() => new AuthFailed({ message: tClient("fail.unexpected") })),
      )
    })

/**
 * How a server says it can't take a call at all: `effect/rpc` answers with a defect in words, "Unknown request tag: …"
 * or a schema's "Missing key …". Any other defect stays one.
 */
const outdated = (defect: unknown): Effect.Effect<never, ServerOutdated> => {
  const text = typeof defect === "string" ? defect : defect instanceof Error ? defect.message : ""
  const unknown = text.startsWith("Unknown request tag: ")
  return unknown || text.startsWith("Missing key")
    ? Effect.fail(new ServerOutdated({ message: tClient("fail.outdated"), payload: unknown ? null : text }))
    : Effect.die(defect)
}
/** A GET without a session; a 404 reads as null. */
const getPublic = <A, I>(url: string, schema: Schema.Codec<A, I>) =>
  Effect.tryPromise({
    try: (signal) => fetch(url, { signal }).then((r): Promise<unknown> | null => (r.status === 404 ? null : r.json())),
    catch: () => new Offline({ message: tClient("fail.unreachable") }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: "5 seconds",
      orElse: () => Effect.fail(new Offline({ message: tClient("fail.unreachable") })),
    }),
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.mapError((e) => (e._tag === "Offline" ? e : new Offline({ message: tClient("fail.unexpected") }))),
  )

/**
 * What the server itself says about summaries. A server from before `rules` reads as `OPEN_RULES`, which has them on,
 * but it knows nothing of them: only a rule it really sent counts.
 */
const SentRule = Schema.Struct({ rules: Schema.Struct({ summaries: SummariesRule }) })
const infoOf = (json: unknown) =>
  Schema.decodeUnknownEffect(ServerInfo)(json).pipe(
    Effect.map((info): ServerInfo =>
      Schema.is(SentRule)(json) ? info : { ...info, rules: { ...info.rules, summaries: "off" } },
    ),
    Effect.mapError(() => new Offline({ message: tClient("fail.unexpected") })),
  )

/** 1 s, 2 s, 4 s … 30 s, jittered: how both streams wait before they try again. */
const backoff = Schedule.exponential("1 second").pipe(
  Schedule.modifyDelay(({ duration }) => Effect.succeed(Duration.min(duration, Duration.seconds(30)))),
  Schedule.jittered,
)

const wsUrl = (base: string) => base.replace(/^http/, "ws")

export const layerReal = (baseUrl: string, tokens: TokenStore) =>
  Layer.effect(
    NawahClient,
    Effect.gen(function* () {
      const api = (path: string) => `${baseUrl}/api/auth/${path}`
      type Client = Effect.Success<ReturnType<typeof makeClient>>
      const current = yield* SynchronizedRef.make(Option.none<{ client: Client; scope: Scope.Closeable }>())
      /** The server refused the stored session (401 on ws-ticket). Cleared by the next sign-in. */
      const ended = yield* Ref.make(false)
      /** The server said (`info`) that it has summaries: until then none of their RPCs is sent. */
      let summariesOn = false

      const ticket = tokens.get.pipe(
        Effect.flatMap((token) => post(api("ws-ticket"), {}, token)),
        Effect.flatMap((res) =>
          res.status === 401
            ? Ref.set(ended, true).pipe(
                Effect.andThen(tokens.set(null)),
                Effect.andThen(Effect.die(new Unauthenticated())),
              )
            : readJson(TicketResponse)(res),
        ),
        Effect.map(({ ticket }) => `${wsUrl(baseUrl)}/rpc?ticket=${encodeURIComponent(ticket)}`),
        // The socket's url can't fail; `ended` carries the reason to `call` and `live`.
        Effect.orDie,
      )

      // The protocol (and its socket) must live in the client's scope: `Effect.provide`
      // would close it as soon as `RpcClient.make` returns, and the socket would never open.
      const makeClient = (scope: Scope.Scope) =>
        Effect.gen(function* () {
          const opened = yield* Deferred.make<void>()
          const protocol = RpcClient.layerProtocolSocket({ retryTransientErrors: true }).pipe(
            Layer.provide([
              Socket.layerWebSocket(ticket).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
              RpcSerialization.layerJson,
              Layer.succeed(RpcClient.ConnectionHooks, {
                onConnect: Deferred.succeed(opened, undefined),
                onDisconnect: Effect.void,
              }),
            ]),
          )
          const ctx = yield* Layer.buildWithScope(protocol, scope)
          const rpc = yield* RpcClient.make(
            NawahRpcs.merge(AgentRpcs, SummaryRpcs, PushRpcs, ChatRpcs, ConsentRpcs, ReportRpcs),
            {
              flatten: true,
            },
          ).pipe(Effect.provideContext(ctx), Scope.provide(scope))
          // Dropped before it ever opened (a refused session): nobody waits for this socket any more.
          yield* Scope.addFinalizer(scope, Deferred.die(opened, "closed"))
          return { rpc, opened }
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
      // The socket lives in its own scope (see makeClient); close it with the layer, say on an account switch.
      yield* Effect.addFinalizer(() => drop)

      const isApiError = Schema.is(ApiError)
      const send = ((tag: string, payload: unknown) =>
        client.pipe(
          Effect.flatMap(({ rpc }) =>
            (rpc as unknown as (t: string, p: unknown) => Effect.Effect<unknown, unknown>)(tag, payload),
          ),
          Effect.catchDefect(outdated),
          Effect.catch((e) =>
            Ref.get(ended).pipe(
              Effect.flatMap((gone) =>
                Effect.fail<ClientFailure>(
                  isApiError(e) || e instanceof ServerOutdated
                    ? e
                    : gone
                      ? new Unauthenticated()
                      : new Offline({ message: tClient("fail.offline") }),
                ),
              ),
            ),
          ),
        )) as unknown as Call
      const call = guardSummaries(() => summariesOn, send)

      const tickets = ticketCache(call("media.ticket", {}))

      const session = (path: string, body: unknown) =>
        post(api(path), body, null).pipe(
          Effect.flatMap(readJson(SessionResponse)),
          Effect.tap((s) => tokens.set(s.token)),
          Effect.tap(() => Effect.sync(tickets.clear)),
          Effect.tap(() => drop),
          Effect.tap(() => Ref.set(ended, false)),
          Effect.map((s) => s.person),
        )

      // Connected only once the socket has really opened, not when we start dialing.
      const once = Stream.unwrap(
        client.pipe(
          Effect.map(({ rpc, opened }) =>
            Stream.merge(
              Stream.fromEffect(Deferred.await(opened)).pipe(Stream.map((): LiveSignal => ({ _tag: "Connected" }))),
              rpc("events.subscribe", undefined).pipe(Stream.map((event): LiveSignal => ({ _tag: "Event", event }))),
            ).pipe(
              // A server from before stickers refuses this stream, and only it. The events decide when to reconnect.
              Stream.merge(
                rpc("stickers.changes", undefined).pipe(
                  Stream.map((): LiveSignal => ({ _tag: "StickersChanged" })),
                  Stream.catchCause(() => Stream.empty),
                ),
                { haltStrategy: "left" },
              ),
              Stream.merge(
                rpc("reports.changes", undefined).pipe(
                  Stream.map((): LiveSignal => ({ _tag: "ReportsChanged" })),
                  Stream.catchCause(() => Stream.empty),
                ),
                { haltStrategy: "left" },
              ),
            ),
          ),
        ),
      )

      const live: Stream.Stream<LiveSignal> = once.pipe(
        Stream.catchCause(() =>
          Stream.unwrap(
            Ref.get(ended).pipe(
              Effect.map((gone) =>
                gone
                  ? // terminal: the session is gone, so don't redial
                    Stream.fromEffect(drop.pipe(Effect.as<LiveSignal>({ _tag: "Ended" })))
                  : Stream.concat(
                      Stream.make({ _tag: "Disconnected" } as const),
                      Stream.fromEffect(drop.pipe(Effect.andThen(Effect.fail("retry")))),
                    ),
              ),
            ),
          ),
        ),
        Stream.retry(backoff),
        Stream.orDie,
      )

      // On the same socket as `live`, but it only ever waits for one: it never drops the client, and any end of it
      // (an error, a defect, an event this app can't read, the socket going) is a quiet retry.
      const summariesOnce = Stream.unwrap(
        client.pipe(
          Effect.tap(({ opened }) => Deferred.await(opened)),
          Effect.map(({ rpc }) =>
            Stream.merge(
              Stream.succeed<SummarySignal>({ _tag: "Subscribed" }),
              rpc("summaries.subscribe", undefined).pipe(
                Stream.map((event): SummarySignal => ({ _tag: "Event", event })),
              ),
            ),
          ),
        ),
      )
      const summaries: Stream.Stream<SummarySignal> = Stream.unwrap(
        Ref.get(ended).pipe(
          Effect.map((gone) =>
            gone || !summariesOn
              ? Stream.empty
              : summariesOnce.pipe(
                  Stream.catchCause(() => Stream.empty),
                  // However it ended, ask again; a refused session or summaries turned off stop that above.
                  Stream.concat(Stream.fail("retry")),
                ),
          ),
        ),
      ).pipe(Stream.retry(backoff), Stream.orDie)

      const forget = tokens.set(null).pipe(Effect.andThen(Effect.sync(tickets.clear)), Effect.andThen(drop))

      return {
        mode: "real",
        serverUrl: baseUrl,
        info: getPublic(`${baseUrl}/api/info`, Schema.Unknown).pipe(
          Effect.flatMap(infoOf),
          Effect.tap((info) => Effect.sync(() => (summariesOn = info.rules.summaries !== "off"))),
        ),
        policy: (page, lang) => getPublic(`${baseUrl}/api/policies/${page}?lang=${lang}`, Schema.NullOr(PolicyDoc)),
        restore: tokens.get.pipe(
          Effect.flatMap((token) =>
            token === null
              ? Effect.succeed(null)
              : call("me.get", {}).pipe(
                  Effect.map((me) => me.person),
                  // Only a refused session is gone; offline keeps the token for the next try.
                  Effect.catchTag("Unauthenticated", () => tokens.set(null).pipe(Effect.as(null))),
                ),
          ),
        ),
        signIn: (input) => session("sign-in", input),
        signUp: (input) => session("sign-up", input),
        emailCode: (input) =>
          post(api("email-code"), input, null).pipe(Effect.flatMap(readJson(Schema.Struct({}))), Effect.asVoid),
        resetPassword: (input) => session("reset-password", input),
        appealBan: (input) =>
          post(api("appeal"), input, null).pipe(
            Effect.flatMap(readJson(BannedAnswer)),
            Effect.map((a) => a.ban),
          ),
        invitePreview: (code) =>
          getPublic(`${baseUrl}/api/og?path=${encodeURIComponent(`/join/${code}`)}`, Schema.NullOr(PageMeta)),
        channelInvitePreview: (code) =>
          getPublic(`${baseUrl}/api/og?path=${encodeURIComponent(`/cj/${code}`)}`, Schema.NullOr(PageMeta)),
        personInvitePreview: (code) =>
          getPublic(`${baseUrl}/api/og?path=${encodeURIComponent(personInvitePath(code))}`, Schema.NullOr(PageMeta)),
        inviteCard: (code) =>
          getPublic(`${baseUrl}/api/invite?code=${encodeURIComponent(code)}`, Schema.NullOr(InviteCard)),
        signOut: tokens.get.pipe(
          Effect.flatMap((token) => post(api("sign-out"), {}, token)),
          Effect.ignore,
          Effect.andThen(forget),
        ),
        deleteAccount: (input) =>
          tokens.get.pipe(
            Effect.flatMap((token) => post(`${baseUrl}/api/account/delete`, input, input.email ? null : token)),
            Effect.flatMap(readJson(Schema.Struct({}))),
            Effect.andThen(forget),
          ),
        call,
        upload: (file, meta, onProgress) =>
          tokens.get.pipe(Effect.flatMap((token) => uploadMedia(baseUrl, token, file, meta, onProgress))),
        mediaUrl: (id) =>
          tickets.get.pipe(Effect.map((ticket) => `${baseUrl}/api/media/${id}?ticket=${encodeURIComponent(ticket)}`)),
        live,
        summaries,
      } satisfies NawahClientShape
    }),
  )
