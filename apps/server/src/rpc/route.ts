import { AgentRpcs, ChatRpcs, NawahRpcs, PushRpcs, SummaryRpcs } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { AuthService } from "../auth/AuthService.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { pushHandlers } from "../push/handlers.ts"
import { agentHandlers } from "./agentHandlers.ts"
import { chatHandlers } from "./chatHandlers.ts"
import { handlers } from "./handlers.ts"
import { summaryHandlers } from "./summaryHandlers.ts"

/**
 * `GET /rpc?ticket=`: redeems the one-use ticket (refusing with 401 when it is missing, used or
 * expired), then serves `NawahRpcs` on the upgraded socket as that person.
 */
/** NawahRpcs, AgentRpcs (specs/bot-platform/SPEC.md §9), SummaryRpcs and PushRpcs (specs/bot-summaries), and ChatRpcs on one socket. */
const AllRpcs = NawahRpcs.merge(AgentRpcs, SummaryRpcs, PushRpcs, ChatRpcs)

const rpcSocket = Effect.gen(function* () {
  const auth = yield* AuthService
  const request = yield* HttpServerRequest.HttpServerRequest
  const ticket = new URL(request.url, "http://localhost").searchParams.get("ticket")
  const redeemed = ticket ? yield* auth.redeemTicket(ticket).pipe(Effect.option) : null
  if (!redeemed || redeemed._tag === "None") return HttpServerResponse.empty({ status: 401 })
  const { personId, sessionHash, sessionId } = redeemed.value

  // A server and a handler set per socket: the handlers close over this socket's CurrentPerson.
  const person = Layer.succeed(CurrentPerson, { personId, sessionId })
  // In steps: with this many calls, one expression for all of it is past TypeScript's limit.
  const served = Layer.mergeAll(
    NawahRpcs.toLayer(handlers),
    AgentRpcs.toLayer(agentHandlers),
    SummaryRpcs.toLayer(summaryHandlers),
    PushRpcs.toLayer(pushHandlers),
    ChatRpcs.toLayer(chatHandlers),
  ).pipe(Layer.provide(person), Layer.provideMerge(RpcSerialization.layerJson))
  const upgrade = RpcServer.toHttpEffectWebsocket(AllRpcs)
  const socket = Effect.scoped(Effect.flatten(upgrade))
  const response = Effect.provide(socket, served)
  // The socket lives as long as the session: signing out (or expiry) closes it.
  const ended = auth.sessionEnded(sessionHash).pipe(Effect.as(HttpServerResponse.empty({ status: 401 })))
  return yield* Effect.raceFirst(response, ended)
})

export const RpcRoute = HttpRouter.add("GET", "/rpc", rpcSocket)
