/**
 * The Bot part of the smoke test (`SMOKE_BOT=1 bun scripts/smoke.ts`): a scripted connector stands in
 * for T3. It links with a code, serves commands, asks for one approval, answers "pong", and is revoked.
 */
import type { ConnectorCommand, ConnectorId, TurnId } from "@nawah/contracts"
import { Effect, Fiber, type Option, Stream } from "effect"
import { connectConnector, post, type Client } from "./client.ts"

type Step = <A, R>(name: string, effect: Effect.Effect<A, unknown, R>) => Effect.Effect<Option.Option<A>, never, R>
const check = (ok: boolean, what: string) => (ok ? Effect.void : Effect.fail(what))

const waitUntil = <A>(what: string, read: Effect.Effect<A, unknown>, ok: (a: A) => boolean) =>
  Effect.gen(function* () {
    for (let i = 0; i < 60; i++) {
      const a = yield* read
      if (ok(a)) return a
      yield* Effect.sleep("100 millis")
    }
    return yield* Effect.fail(`timed out waiting for ${what}`)
  })

export const botSteps = (baseUrl: string, a: Client, run: string, step: Step) =>
  Effect.gen(function* () {
    const link = yield* step(
      "connect a computer: link code, claim, hello",
      Effect.gen(function* () {
        const link = yield* a["connectors.createLink"]({})
        const claimed = yield* Effect.promise(() =>
          post(baseUrl, "/api/connectors/claim", { code: link.code, machineName: `smoke-${run}` }),
        )
        yield* check(claimed.status === 200, `claim answered ${claimed.status}`)
        const { connectorId, token } = claimed.json as { connectorId: ConnectorId; token: string }
        const again = yield* Effect.promise(() =>
          post(baseUrl, "/api/connectors/claim", { code: link.code, machineName: "again" }),
        )
        yield* check(again.status === 401, `a used code answered ${again.status}`)
        const client = yield* connectConnector(baseUrl, token)
        yield* client["connector.hello"]({
          machineName: `smoke-${run}`,
          t3Version: "0.0.0-smoke",
          connectorVersion: "0",
        })
        const seen: Array<ConnectorCommand> = []
        const serving = yield* client["connector.commands"]().pipe(
          Stream.runForEach((cmd) => {
            seen.push(cmd)
            const ok = { commandId: cmd.commandId, ok: true, error: null } as const
            if (cmd._tag === "ListProjects")
              return client["connector.result"]({
                ...ok,
                projects: [{ id: "smoke-project" as never, name: "Smoke", path: "/tmp/smoke" }],
              })
            if (cmd._tag === "StartTurn")
              return client["connector.result"]({ ...ok, t3ThreadId: "smoke-thread" as never })
            return client["connector.result"](ok)
          }),
          Effect.forkScoped,
        )
        const mine = yield* waitUntil(
          "the computer to be online",
          a["connectors.list"]({}),
          (l) => l[0]?.online === true,
        )
        yield* check(mine[0]!.id === connectorId, "the computer is listed")
        return { connectorId, client, seen, serving }
      }),
    )
    if (link._tag === "None") return
    const { connectorId, client, seen, serving } = link.value

    yield* step(
      "a Bot on a project: DM, approval, Allow once, reply streams to pong",
      Effect.gen(function* () {
        const projects = yield* a["connectors.projects"]({ connectorId })
        yield* check(projects[0]?.name === "Smoke", "projects come from the computer")
        const bot = yield* a["bots.create"]({
          connectorId,
          t3ProjectId: projects[0]!.id,
          handle: `smokebot_${run}`,
          displayName: "Smoke",
          replyIn: "mention",
          runtimeMode: "auto",
          model: null,
        })
        const chat = yield* a["bots.openChat"]({ botId: bot.id })
        yield* a["messages.send"]({
          conversationId: chat.id,
          body: "ping",
          clientId: `ping-${run}`,
          threadRootId: null,
          alsoSentToRoom: false,
        })
        const start = yield* waitUntil(
          "StartTurn",
          Effect.sync(() => seen.find((c) => c._tag === "StartTurn")),
          (c) => c !== undefined,
        )
        if (start?._tag !== "StartTurn") return
        const turnId: TurnId = start.turnId
        yield* client["connector.turnEvent"]({
          event: {
            _tag: "ApprovalRequested",
            turnId,
            requestId: "smoke-req" as never,
            tool: "command",
            summary: "echo hi",
            detail: null,
          },
        })
        const [approval] = yield* waitUntil("the approval", a["approvals.pending"]({}), (p) => p.length === 1)
        yield* a["approvals.decide"]({ approvalId: approval!.id, decision: "allow-once" })
        yield* waitUntil(
          "Respond accept",
          Effect.sync(() => seen.find((c) => c._tag === "Respond")),
          (c) => c !== undefined,
        )
        yield* check(
          seen.some((c) => c._tag === "Respond" && c.decision === "accept"),
          "the connector was told accept",
        )
        yield* client["connector.turnEvent"]({ event: { _tag: "Text", turnId, text: "po" } })
        yield* client["connector.turnEvent"]({ event: { _tag: "Completed", turnId, text: "pong" } })
        const reply = yield* waitUntil(
          "the reply",
          a["messages.list"]({ conversationId: chat.id, beforeSeq: null, limit: 20 }),
          (m) => m.some((x) => x.kind === "bot-reply" && !x.streaming),
        )
        yield* check(reply.find((x) => x.kind === "bot-reply")?.body === "pong", "the reply is pong")
        const status = (yield* a["bots.list"]({}))[0]?.status.state
        yield* check(status === "idle", `status ${status}`)
      }),
    )

    yield* step(
      "revoke: the computer goes, the Bot is off, the connector is told",
      Effect.gen(function* () {
        yield* a["connectors.revoke"]({ connectorId })
        const exit = yield* Fiber.await(serving)
        yield* check(
          exit._tag === "Failure" && String(exit.cause).includes("ConnectorRevoked"),
          "the command stream ended with ConnectorRevoked",
        )
        const bots = yield* waitUntil("the Bot to go off", a["bots.list"]({}), (b) => b[0]?.status.state === "off")
        yield* check(bots[0]!.status.detail === "off, messages wait", "off, messages wait")
      }),
    )
  })
