import { noticeAhead, ServerInfo } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { ServerConfig } from "../config/ServerConfig.ts"
import { Policies } from "../policies/Policies.ts"
import { now } from "../util.ts"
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
      const policyNotice = noticeAhead(about.policyNotice, yield* now)
      const safety = about.safety && (yield* workspace.ownerId) !== null
      const body = { app: "nawah" as const, name: serverName, rules, needsSetup, ...about, policyNotice, safety }
      return yield* HttpServerResponse.schemaJson(ServerInfo)(body)
    }).pipe(Effect.orDie)
    return HttpRouter.add("GET", "/api/info", info)
  }),
)
