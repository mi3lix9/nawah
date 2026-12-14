import { NawahRpcs } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { AuthService } from "../auth/AuthService.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { handlers } from "./handlers.ts"

/**
 * `GET /rpc?ticket=`: redeems the one-use ticket (refusing with 401 when it is missing, used or
 * expired), then serves `NawahRpcs` on the upgraded socket as that person.
 */
const rpcSocket = Effect.gen(function* () {
  const auth = yield* AuthService
  const request = yield* HttpServerRequest.HttpServerRequest
  const ticket = new URL(request.url, "http://localhost").searchParams.get("ticket")
  const personId = ticket ? yield* auth.redeemTicket(ticket).pipe(Effect.option) : null
  if (!personId || personId._tag === "None") return HttpServerResponse.empty({ status: 401 })

  // A server and a handler set per socket: the handlers close over this socket's CurrentPerson.
  const person = Layer.succeed(CurrentPerson, { personId: personId.value })
  return yield* Effect.scoped(Effect.flatMap(RpcServer.toHttpEffectWebsocket(NawahRpcs), (upgrade) => upgrade)).pipe(
    Effect.provide(NawahRpcs.toLayer(handlers).pipe(Layer.provide(person))),
    Effect.provide(RpcSerialization.layerJson),
  )
})

export const RpcRoute = HttpRouter.add("GET", "/rpc", rpcSocket)
