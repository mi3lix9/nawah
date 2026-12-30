import { ServerInfo } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { ServerConfig } from "../config/ServerConfig.ts"
import { Policies } from "../policies/Policies.ts"
import { Workspace } from "../workspace/Workspace.ts"

/** No auth: a client calls this before it has an account on the server. */
export const InfoRoutes = Layer.unwrap(
  Effect.gen(function* () {
    const { serverName } = yield* ServerConfig
    const { rules } = yield* OwnerSettingsRef
    const workspace = yield* Workspace
    const { about } = yield* Policies
    const info = Effect.gen(function* () {
      const needsSetup = yield* workspace.needsSetup
      const safety = about.safety && (yield* workspace.ownerId) !== null
      return yield* HttpServerResponse.schemaJson(ServerInfo)({
        app: "nawah",
        name: serverName,
        rules,
        needsSetup,
        ...about,
        safety,
      })
    }).pipe(Effect.orDie)
    return HttpRouter.add("GET", "/api/info", info)
  }),
)
