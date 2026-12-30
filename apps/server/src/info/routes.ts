import { ServerInfo } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { ServerConfig } from "../config/ServerConfig.ts"
import { Workspace } from "../workspace/Workspace.ts"

/** No auth: a client calls this before it has an account on the server. */
export const InfoRoutes = Layer.unwrap(
  Effect.gen(function* () {
    const { serverName } = yield* ServerConfig
    const { rules } = yield* OwnerSettingsRef
    const workspace = yield* Workspace
    const info = Effect.flatMap(workspace.needsSetup, (needsSetup) =>
      HttpServerResponse.schemaJson(ServerInfo)({
        app: "nawah",
        name: serverName,
        rules,
        needsSetup,
        accountDeletion: true,
      }),
    ).pipe(Effect.orDie)
    return HttpRouter.add("GET", "/api/info", info)
  }),
)
