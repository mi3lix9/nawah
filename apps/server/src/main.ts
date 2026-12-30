import { BunHttpServer, BunRuntime } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { makeAppLayer } from "./AppLayer.ts"
import { AccountRoutes } from "./accounts/routes.ts"
import { AuthRoutes } from "./auth/routes.ts"
import { ConnectionRoutes } from "./connections/routes.ts"
import { AutomationRoutes } from "./automations/routes.ts"
import { ConnectorRoutes } from "./connectors/routes.ts"
import { InfoRoutes } from "./info/routes.ts"
import { LinkRoutes } from "./links/routes.ts"
import { McpRoutes } from "./mcp/routes.ts"
import { ServerConfig } from "./config/ServerConfig.ts"
import { dbLayer } from "./db/Db.ts"
import { InviteRoutes } from "./groups/inviteRoutes.ts"
import { PhotoStore } from "./groups/PhotoStore.ts"
import { MediaRoutes } from "./media/routes.ts"
import { MediaStore } from "./media/MediaStore.ts"
import { PolicyRoutes } from "./policies/routes.ts"
import { pushKeys } from "./push/settings.ts"
import { RpcRoute } from "./rpc/route.ts"

const Health = HttpRouter.add("GET", "/healthz", HttpServerResponse.text("ok"))

const Routes = Layer.mergeAll(
  AuthRoutes,
  AccountRoutes,
  RpcRoute,
  ConnectorRoutes,
  McpRoutes,
  AutomationRoutes,
  MediaRoutes,
  InfoRoutes,
  PolicyRoutes,
  LinkRoutes,
  InviteRoutes,
  ConnectionRoutes,
  Health,
)

const Server = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig
    const cors = HttpRouter.cors({
      allowedOrigins: config.corsOrigins,
      allowedHeaders: ["authorization", "content-type", "x-nawah-media"],
      maxAge: 600,
    })
    return HttpRouter.serve(Layer.mergeAll(Routes, cors)).pipe(
      // A socket never ends by itself: without a limit a stop waits 20 seconds for each app and computer still connected.
      Layer.provide(BunHttpServer.layer({ port: config.port, gracefulShutdownTimeout: "2 seconds" })),
      Layer.provide(
        makeAppLayer(dbLayer(config.databaseUrl), {
          photos: config.photos ? PhotoStore.layerS3(config.photos) : PhotoStore.layerNone,
          media: config.photos ? MediaStore.layerS3(config.photos) : MediaStore.layerLocal(config.mediaDir),
          resendApiKey: config.resendApiKey,
          templates: config.templates,
          owner: config.owner,
          banSecret: config.banSecret,
          push: yield* pushKeys,
          inbound: {
            trustProxy: config.trustProxy,
            ...(config.webChatSecret ? { visitorSecret: config.webChatSecret } : {}),
          },
        }),
      ),
    )
  }),
)

BunRuntime.runMain(Layer.launch(Server))
