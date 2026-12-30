import { BunHttpServer } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { AccountRoutes } from "../src/accounts/routes.ts"
import { AuthRoutes } from "../src/auth/routes.ts"
import { AutomationRoutes } from "../src/automations/routes.ts"
import { ConnectorRoutes } from "../src/connectors/routes.ts"
import { LinkRoutes } from "../src/links/routes.ts"
import { MediaRoutes } from "../src/media/routes.ts"
import { RpcRoute } from "../src/rpc/route.ts"
import { TestApp } from "./support.ts"

/** The real HTTP server (random port) in front of a test app, on a fresh database. */
export const serverFor = (app: typeof TestApp) =>
  HttpRouter.serve(
    Layer.mergeAll(AccountRoutes, AuthRoutes, RpcRoute, ConnectorRoutes, MediaRoutes, AutomationRoutes, LinkRoutes),
  ).pipe(Layer.provideMerge(BunHttpServer.layer({ port: 0 })), Layer.provideMerge(app))
export const Server = serverFor(TestApp)

export const baseUrl = Effect.gen(function* () {
  const { address } = yield* HttpServer.HttpServer
  return HttpServer.formatAddress(address).replace(/\/$/, "")
})
