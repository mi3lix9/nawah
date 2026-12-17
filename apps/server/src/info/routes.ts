import { ServerInfo } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { ServerConfig } from "../config/ServerConfig.ts"

/** No auth: a client calls this before it has an account on the server. */
export const InfoRoutes = Layer.unwrap(
  Effect.gen(function* () {
    const { serverName } = yield* ServerConfig
    const body = HttpServerResponse.schemaJson(ServerInfo)({ app: "nawah", name: serverName }).pipe(Effect.orDie)
    return HttpRouter.add("GET", "/api/info", body)
  }),
)
