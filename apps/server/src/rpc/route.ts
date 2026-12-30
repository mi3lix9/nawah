import { AgentRpcs, ChatRpcs, ConsentRpcs, NawahRpcs, PushRpcs, ReportRpcs, SummaryRpcs } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { AuthService } from "../auth/AuthService.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { consentHandlers } from "../consent/handlers.ts"
import { pushHandlers } from "../push/handlers.ts"
import { reportHandlers } from "../reports/handlers.ts"
import { guarded } from "../reports/reading.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { agentHandlers } from "./agentHandlers.ts"
import { chatHandlers } from "./chatHandlers.ts"
import { handlers } from "./handlers.ts"
import { summaryHandlers } from "./summaryHandlers.ts"

/**
 * `GET /rpc?ticket=`: redeems the one-use ticket (refusing with 401 when it is missing, used or
 * expired), then serves `NawahRpcs` on the upgraded socket as that person.
 */
/** NawahRpcs, AgentRpcs (specs/bot-platform/SPEC.md §9), SummaryRpcs and PushRpcs (specs/bot-summaries), ChatRpcs, ConsentRpcs and ReportRpcs on one socket. */
const AllRpcs = NawahRpcs.merge(AgentRpcs, SummaryRpcs, PushRpcs, ChatRpcs, ConsentRpcs, ReportRpcs)

const rpcSocket = Effect.gen(function* () {
  const auth = yield* AuthService
  const request = yield* HttpServerRequest.HttpServerRequest
  const ticket = new URL(request.url, "http://localhost").searchParams.get("ticket")
  const redeemed = ticket ? yield* auth.redeemTicket(ticket).pipe(Effect.option) : null
  if (!redeemed || redeemed._tag === "None") return HttpServerResponse.empty({ status: 401 })
  const { personId, sessionHash, sessionId } = redeemed.value

  /** Someone suspended only reads, whatever call they make (reports/reading.ts). */
  const acts = (yield* Workspace).requireActs(personId)
  const only = <H extends object>(all: H) => guarded(all, acts)

  // A server and a handler set per socket: the handlers close over this socket's CurrentPerson.
  const person = Layer.succeed(CurrentPerson, { personId, sessionId })
  return yield* Effect.scoped(Effect.flatMap(RpcServer.toHttpEffectWebsocket(AllRpcs), (upgrade) => upgrade)).pipe(
    Effect.provide(
      Layer.mergeAll(
        NawahRpcs.toLayer(Effect.map(handlers, only)),
        AgentRpcs.toLayer(Effect.map(agentHandlers, only)),
        SummaryRpcs.toLayer(Effect.map(summaryHandlers, only)),
        PushRpcs.toLayer(Effect.map(pushHandlers, only)),
        ChatRpcs.toLayer(Effect.map(chatHandlers, only)),
        ConsentRpcs.toLayer(Effect.map(consentHandlers, only)),
        ReportRpcs.toLayer(Effect.map(reportHandlers, only)),
      ).pipe(Layer.provide(person)),
    ),
    Effect.provide(RpcSerialization.layerJson),
    // The socket lives as long as the session: signing out (or expiry) closes it.
    Effect.raceFirst(auth.sessionEnded(sessionHash).pipe(Effect.as(HttpServerResponse.empty({ status: 401 })))),
  )
})

export const RpcRoute = HttpRouter.add("GET", "/rpc", rpcSocket)
