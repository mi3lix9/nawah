import { ClaimRequest, ClaimResponse, ConnectorRpcs } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { ConnectorRegistry } from "./ConnectorRegistry.ts"
import { ConnectorService } from "./ConnectorService.ts"
import { CurrentConnector } from "./CurrentConnector.ts"
import { connectorHandlers } from "./handlers.ts"

const fail = (status: number, error: string, message: string) =>
  HttpServerResponse.jsonUnsafe({ error, message }, { status })

/** `POST /api/connectors/claim`: a link code for a connector token. Wrong, used and expired codes all answer 401. */
const claim = Effect.gen(function* () {
  const connectors = yield* ConnectorService
  const req = yield* Effect.option(HttpServerRequest.schemaBodyJson(ClaimRequest))
  if (req._tag === "None") return fail(400, "Invalid", "Invalid claim")
  const claimed = yield* connectors.claim(req.value.code, req.value.machineName).pipe(Effect.option)
  if (claimed._tag === "None") return fail(401, "Unauthenticated", "The link code is wrong, used or expired")
  return yield* HttpServerResponse.schemaJson(ClaimResponse)(claimed.value)
})

/**
 * `GET /connector`: the connector token in `Authorization: Bearer` picks the connector (401 when it is
 * unknown, a session token is not a connector token, or its owner is out of the workspace). A revoked token may
 * connect; its `hello` is answered with `ConnectorRevoked`, which is what tells the connector to delete its config.
 */
const connectorSocket = Effect.gen(function* () {
  const connectors = yield* ConnectorService
  const request = yield* HttpServerRequest.HttpServerRequest
  const token = /^Bearer (.+)$/.exec(request.headers["authorization"] ?? "")?.[1]
  const auth = token ? yield* connectors.authenticate(token).pipe(Effect.option) : null
  if (!auth || auth._tag === "None") return HttpServerResponse.empty({ status: 401 })

  const registry = yield* ConnectorRegistry
  const connector = Layer.succeed(CurrentConnector, auth.value)
  return yield* Effect.scoped(
    Effect.flatMap(RpcServer.toHttpEffectWebsocket(ConnectorRpcs), (upgrade) => upgrade),
  ).pipe(
    Effect.provide(ConnectorRpcs.toLayer(connectorHandlers).pipe(Layer.provide(connector))),
    Effect.provide(RpcSerialization.layerJson),
    // The socket lives while its owner may use the server.
    Effect.raceFirst(
      registry.disconnected(auth.value.connectorId).pipe(Effect.as(HttpServerResponse.empty({ status: 401 }))),
    ),
  )
})

export const ConnectorRoutes = Layer.mergeAll(
  HttpRouter.add("POST", "/api/connectors/claim", claim),
  HttpRouter.add("GET", "/connector", connectorSocket),
)
