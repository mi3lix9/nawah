import { DEFAULT_GATES, type BotId, type Gates, type GroupId, type PersonId } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { BotGates } from "../src/connections/BotGates.ts"
import { ConnectionService } from "../src/connections/ConnectionService.ts"
import type { Inbound } from "../src/connections/InboundSettings.ts"
import { OutsideHttp, OutsideHttpError, type OutsideRequest } from "../src/connections/OutsideHttp.ts"
import { PhotoStore } from "../src/groups/PhotoStore.ts"
import { makeTestApp } from "./support.ts"

/**
 * Stand-ins for Resend and Telegram: every request is recorded; Telegram's getUpdates answers what `updates` holds
 * (then empties it). `fail` makes the next requests fail.
 */
export const fakeOutside = () => {
  const state = {
    calls: [] as Array<OutsideRequest>,
    updates: [] as Array<unknown>,
    fail: null as string | null,
    username: "acme_bot",
  }
  const answer = (req: OutsideRequest): unknown => {
    if (req.url.startsWith("https://api.resend.com/")) return { id: `re_${state.calls.length}` }
    const method = req.url.split("/").at(-1)
    if (method === "getMe") return { ok: true, result: { id: 42, username: state.username } }
    if (method === "sendMessage") return { ok: true, result: { message_id: state.calls.length } }
    if (method === "getUpdates") return { ok: true, result: state.updates.splice(0) }
    return { ok: false, description: "unknown method" }
  }
  const layer = Layer.succeed(
    OutsideHttp,
    OutsideHttp.of({
      request: (req) =>
        Effect.suspend(() => {
          state.calls.push(req)
          if (state.fail !== null) return Effect.fail(new OutsideHttpError({ reason: state.fail, status: 500 }))
          return Effect.succeed(answer(req))
        }),
    }),
  )
  return { state, layer }
}

/** Gates per Bot, set by the test; the rest get the defaults. */
export const fakeGates = () => {
  const gates = new Map<string, Gates>()
  const layer = Layer.succeed(
    BotGates,
    BotGates.of({ of: (botId: BotId) => Effect.succeed(gates.get(botId) ?? DEFAULT_GATES) }),
  )
  return { gates, layer }
}

/** The test app with both stand-ins. */
export const connectionsApp = (resendApiKey: string | null = null, inbound?: Partial<Inbound>) => {
  const outside = fakeOutside()
  const gates = fakeGates()
  return {
    outside: outside.state,
    gates: gates.gates,
    layer: makeTestApp(PhotoStore.layerMemory, {
      outsideHttp: outside.layer,
      botGates: gates.layer,
      resendApiKey,
      ...(inbound ? { inbound } : {}),
    }),
  }
}

/** A Connection of `kind` landing in `roomId`, made by the Group's owner. */
export const connect = (
  owner: PersonId,
  groupId: GroupId,
  roomId: string,
  kind: "webhook" | "email" | "telegram" | "web-chat",
  extra: { secret?: string; fromAddress?: string; name?: string } = {},
) =>
  Effect.flatMap(Effect.service(ConnectionService), (connections) =>
    connections.save(owner, groupId, null, {
      kind,
      name: extra.name ?? `${kind} in`,
      roomId: roomId as never,
      enabled: true,
      ...(extra.secret !== undefined ? { secret: extra.secret } : kind === "telegram" ? { secret: "123:abc" } : {}),
      ...(extra.fromAddress !== undefined
        ? { fromAddress: extra.fromAddress }
        : kind === "email"
          ? { fromAddress: "support@acme.test" }
          : {}),
    }),
  )
