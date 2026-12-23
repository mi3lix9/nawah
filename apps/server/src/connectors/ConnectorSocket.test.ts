import { it } from "@effect/vitest"
import { ConnectorRevoked, ConnectorRpcs, type ConnectorCommand, type ConnectorId } from "@nawah/contracts"
import { Effect, Exit, Fiber, Layer, Stream } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import * as Socket from "effect/socket/Socket"
import { expect } from "vitest"
import { as, botStatus, everything, promptBody, turnStates, until, waitFor } from "../../test/bots.ts"
import { Server, baseUrl } from "../../test/httpServer.ts"
import { person, send } from "../../test/support.ts"
import { post, wsTicket } from "../../scripts/client.ts"
import { AuthService } from "../auth/AuthService.ts"
import { ConnectorRegistry } from "./ConnectorRegistry.ts"
import { ConnectorService } from "./ConnectorService.ts"

/** Bun's WebSocket takes `{ headers }`, which a connector needs for `Authorization: Bearer`. */
const BunWebSocket = WebSocket as unknown as new (url: string, init?: unknown) => Socket.WebSocketLike
const withHeaders = Layer.succeed(Socket.WebSocketConstructor)((url, options) =>
  options !== undefined && typeof options === "object" && "headers" in options
    ? new BunWebSocket(url, { headers: options.headers })
    : new BunWebSocket(url, options),
)

/** A connector as the real one dials in: an RPC client on `GET /connector` with its bearer token. */
const connectorClient = (url: string, token: string) =>
  Effect.gen(function* () {
    const protocol = RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        Socket.layerWebSocket(`${url.replace(/^http/, "ws")}/connector`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ),
      Layer.provide(withHeaders),
      Layer.provide(RpcSerialization.layerJson),
    )
    const context = yield* Layer.build(protocol)
    return yield* RpcClient.make(ConnectorRpcs).pipe(Effect.provideContext(context))
  })

const hello = { machineName: "box", t3Version: "0.1.16", connectorVersion: "0.0.0" }

/** Claims a link over HTTP, like `nawah-connector connect` does. */
const claimOverHttp = (url: string, ownerId: Parameters<ConnectorService["Service"]["createLink"]>[0], code?: string) =>
  Effect.gen(function* () {
    const link = yield* (yield* ConnectorService).createLink(ownerId)
    const res = yield* Effect.promise(() =>
      post(url, "/api/connectors/claim", { code: code ?? link.code, machineName: "box" }),
    )
    return { link, res }
  })

/** Answers commands the way the connector does, and keeps what it saw. */
const serve = (client: Effect.Success<ReturnType<typeof connectorClient>>, seen: Array<ConnectorCommand>) =>
  client["connector.commands"]().pipe(
    Stream.runForEach((cmd) => {
      seen.push(cmd)
      switch (cmd._tag) {
        case "ListProjects":
          return client["connector.result"]({
            commandId: cmd.commandId,
            ok: true,
            error: null,
            projects: [{ id: "proj-1" as never, name: "Project One", path: "/tmp/p" }],
          })
        case "StartTurn":
          return client["connector.result"]({
            commandId: cmd.commandId,
            ok: true,
            error: null,
            t3ThreadId: "thread-1" as never,
          })
        default:
          return client["connector.result"]({ commandId: cmd.commandId, ok: true, error: null })
      }
    }),
    Effect.forkScoped,
  )

it.layer(Server, { timeout: 120_000 })("connector socket and claim route", (it) => {
  it.effect("claim: a code gives a token once; wrong, used and malformed requests are refused", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const ann = yield* person("ann")
      const first = yield* claimOverHttp(url, ann.id)
      expect(first.res.status).toBe(200)
      expect(first.res.json).toMatchObject({ connectorId: expect.stringMatching(/^k_/), token: expect.any(String) })
      const again = yield* Effect.promise(() =>
        post(url, "/api/connectors/claim", { code: first.link.code, machineName: "box" }),
      )
      expect(again.status).toBe(401)
      expect((yield* claimOverHttp(url, ann.id, "NOPE-NOPE-NOPE")).res.status).toBe(401)
      expect((yield* Effect.promise(() => post(url, "/api/connectors/claim", { nope: 1 }))).status).toBe(400)
      // A machine name with a NUL (or no name, or a huge one) is a 400, and the code stays usable.
      const link = yield* (yield* ConnectorService).createLink(ann.id)
      for (const machineName of ["a\u0000b", "", "x".repeat(101)])
        expect(
          (yield* Effect.promise(() => post(url, "/api/connectors/claim", { code: link.code, machineName }))).status,
        ).toBe(400)
      expect(
        (yield* Effect.promise(() => post(url, "/api/connectors/claim", { code: link.code, machineName: "box" })))
          .status,
      ).toBe(200)
    }),
  )

  it.effect(
    "a session token, a made-up token and no token are refused on /connector; a connector token is refused on /rpc",
    () =>
      Effect.gen(function* () {
        const url = yield* baseUrl
        const auth = yield* AuthService
        const ann = yield* person("ann")
        const session = yield* auth.signIn({ email: `${ann.handle}@test.dev`, password: "correct horse" })
        const connect = (token?: string) =>
          Effect.promise(() =>
            fetch(`${url}/connector`, token ? { headers: { authorization: `Bearer ${token}` } } : {}),
          )
        expect((yield* connect(session.token)).status).toBe(401)
        expect((yield* connect("made-up")).status).toBe(401)
        expect((yield* connect()).status).toBe(401)

        const { res } = yield* claimOverHttp(url, ann.id)
        const { token } = res.json as { token: string }
        // A connector token is no session: no ws-ticket, and not a ticket either.
        expect((yield* Effect.promise(() => post(url, "/api/auth/ws-ticket", undefined, token))).status).toBe(401)
        expect((yield* Effect.promise(() => fetch(`${url}/rpc?ticket=${token}`))).status).toBe(401)
        // A real session ticket still works on /rpc (the handshake fails only because this isn't a WebSocket upgrade).
        expect((yield* wsTicket(url, session.token)).length).toBeGreaterThan(10)
      }),
  )

  it.effect("a Nawah tool that needs no card is allowed at once and silently; the same words alone get a card", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const ann = yield* person("ann")
      const { res } = yield* claimOverHttp(url, ann.id)
      const { connectorId, token } = res.json as { connectorId: ConnectorId; token: string }
      const client = yield* connectorClient(url, token)
      const seen: Array<ConnectorCommand> = []
      const h = yield* as(ann.id)
      yield* client["connector.hello"](hello)
      yield* serve(client, seen)
      const bot = yield* h["bots.create"]({
        connectorId,
        t3ProjectId: "proj-1" as never,
        handle: "cardbot",
        displayName: "Card",
        replyIn: "mention",
        runtimeMode: "approval-required",
        model: null,
      })
      const chat = yield* h["bots.openChat"]({ botId: bot.id })
      yield* send(ann.id, chat.id, "ping")
      const start = yield* until(
        () => seen.find((c) => c._tag === "StartTurn"),
        (c) => c !== undefined,
      )
      if (start?._tag !== "StartTurn") return
      yield* client["connector.turnEvent"]({ event: { _tag: "Text", turnId: start.turnId, text: "po" } })
      const ask = (requestId: string, more: object) =>
        client["connector.turnEvent"]({
          event: {
            _tag: "ApprovalRequested",
            turnId: start.turnId,
            requestId: requestId as never,
            tool: "command",
            summary: "mcp__nawah__home_list: {}",
            detail: null,
            text: "mcp__nawah__home_list: {}",
            ...more,
          },
        })
      yield* ask("r1", { nawahTool: { name: "home_list", input: {} } })
      const answered = yield* until(
        () => seen.filter((c) => c._tag === "Respond"),
        (c) => c.length === 1,
      )
      expect(answered).toMatchObject([{ requestId: "r1", decision: "accept" }])
      const shown = () => Effect.map(everything(ann, chat.id), (all) => all.map((m) => m.kind))
      expect(yield* shown()).toEqual(["text", "bot-reply"])

      // The words of the request count for nothing: a shell command can say the same.
      yield* ask("r2", {})
      yield* ask("r3", { nawahTool: { name: "messages_send", input: { conversationId: chat.id } } })
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "awaiting-approval")
      expect((yield* shown()).filter((k) => k === "approval")).toHaveLength(2)
      // The card of ours says what will happen, in the owner's own chat; the other has nothing but its words.
      const pending = yield* h["approvals.pending"]({})
      expect(pending.map((a) => a.action).sort((a, b) => Number(b === null) - Number(a === null))).toEqual([
        null,
        {
          tool: "messages_send",
          input: { conversationId: chat.id },
          names: { [chat.id]: { kind: "bot-chat", name: "" } },
        },
      ])
      expect(seen.filter((c) => c._tag === "Respond")).toHaveLength(1)
    }),
  )

  it.effect("end to end over the socket: hello, projects, a turn, revoke", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const ann = yield* person("ann")
      const { res } = yield* claimOverHttp(url, ann.id)
      const { connectorId, token } = res.json as { connectorId: ConnectorId; token: string }
      const client = yield* connectorClient(url, token)
      const seen: Array<ConnectorCommand> = []
      const h = yield* as(ann.id)

      expect(yield* client["connector.hello"](hello)).toEqual({ connectorId })
      const commands = yield* serve(client, seen)
      expect((yield* h["connectors.list"]())[0]).toMatchObject({
        id: connectorId,
        name: "box",
        t3Version: "0.1.16",
        online: true,
      })
      expect(yield* h["connectors.projects"]({ connectorId })).toEqual([
        { id: "proj-1", name: "Project One", path: "/tmp/p" },
      ])

      const bot = yield* h["bots.create"]({
        connectorId,
        t3ProjectId: "proj-1" as never,
        handle: "sockbot",
        displayName: "Sock",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      })
      expect(bot.t3ProjectName).toBe("Project One")
      yield* waitFor(botStatus(bot.id), (s) => s.state === "idle")
      const chat = yield* h["bots.openChat"]({ botId: bot.id })

      yield* send(ann.id, chat.id, "ping")
      yield* until(
        () => seen.filter((c) => c._tag === "StartTurn").length,
        (n) => n === 1,
      )
      const start = seen.find((c) => c._tag === "StartTurn")!
      if (start._tag !== "StartTurn") return
      expect({ ...start, text: promptBody(start.text) }).toMatchObject({
        text: "ann: ping",
        t3ThreadId: null,
        projectId: "proj-1",
      })
      yield* client["connector.turnEvent"]({ event: { _tag: "Text", turnId: start.turnId, text: "po" } })
      yield* client["connector.turnEvent"]({ event: { _tag: "Completed", turnId: start.turnId, text: "pong" } })
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      const reply = (yield* everything(ann, chat.id)).find((m) => m.kind === "bot-reply")!
      expect(reply).toMatchObject({ body: "pong", streaming: false })

      // Another person's connector can't feed events into this Bot's turn.
      const bob = yield* person("bob")
      const other = yield* claimOverHttp(url, bob.id)
      const otherClient = yield* connectorClient(url, (other.res.json as { token: string }).token)
      yield* otherClient["connector.hello"](hello)
      yield* send(ann.id, chat.id, "again")
      yield* until(
        () => seen.filter((c) => c._tag === "StartTurn").length,
        (n) => n === 2,
      )
      const second = seen.filter((c) => c._tag === "StartTurn")[1]!
      if (second._tag !== "StartTurn") return
      yield* otherClient["connector.turnEvent"]({
        event: { _tag: "Completed", turnId: second.turnId, text: "hijacked" },
      })
      // The call above returned, so the server has handled (and dropped) the event: no wait needed.
      expect((yield* turnStates(bot.id))[1]).not.toBe("completed")
      yield* client["connector.turnEvent"]({ event: { _tag: "Completed", turnId: second.turnId, text: "pong again" } })
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed,completed")
      expect((yield* everything(ann, chat.id)).filter((m) => m.kind === "bot-reply").map((m) => m.body)).toEqual([
        "pong",
        "pong again",
      ])

      // Revoke: the command stream fails with ConnectorRevoked, the Bot goes off.
      yield* h["connectors.revoke"]({ connectorId })
      const exit = yield* Fiber.await(commands)
      expect(Exit.isFailure(exit) && String(exit.cause)).toContain("ConnectorRevoked")
      yield* waitFor(botStatus(bot.id), (s) => s.state === "off")
      expect(yield* h["connectors.list"]()).toEqual([])
      // Dialing in again with the revoked token: the socket opens, hello says ConnectorRevoked.
      const again = yield* connectorClient(url, token)
      const revoked = yield* Effect.flip(again["connector.hello"](hello))
      expect(revoked).toBeInstanceOf(ConnectorRevoked)
    }),
  )

  it.effect("a revoked token is answered with ConnectorRevoked on hello and on the command stream", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const ann = yield* person("ann")
      const { res } = yield* claimOverHttp(url, ann.id)
      const { connectorId, token } = res.json as { connectorId: ConnectorId; token: string }
      yield* (yield* as(ann.id))["connectors.revoke"]({ connectorId })
      const client = yield* connectorClient(url, token)
      expect(yield* Effect.flip(client["connector.hello"](hello))).toBeInstanceOf(ConnectorRevoked)
      const streamError = yield* client["connector.commands"]().pipe(Stream.runDrain, Effect.flip)
      expect(streamError).toBeInstanceOf(ConnectorRevoked)
      // It never became online.
      expect(yield* (yield* as(ann.id))["connectors.list"]()).toEqual([])
    }),
  )

  it.effect("a connector revoked after the socket opened is refused on hello and never goes online", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const ann = yield* person("ann")
      const { res } = yield* claimOverHttp(url, ann.id)
      const { connectorId, token } = res.json as { connectorId: ConnectorId; token: string }
      const client = yield* connectorClient(url, token)
      // A round trip proves the upgrade (and its token check) happened before the revoke.
      yield* client["connector.result"]({ commandId: "none" as never, ok: true, error: null })
      yield* (yield* as(ann.id))["connectors.revoke"]({ connectorId })
      expect(yield* Effect.flip(client["connector.hello"](hello))).toBeInstanceOf(ConnectorRevoked)
      expect(yield* (yield* ConnectorRegistry).isOnline(connectorId)).toBe(false)
    }),
  )
})
