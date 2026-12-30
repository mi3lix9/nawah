import { BunHttpServer } from "@effect/platform-bun"
import { it } from "@effect/vitest"
import { OPEN_RULES, ServerInfo } from "@nawah/contracts"
import { ConfigProvider, Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { expect } from "vitest"
import { makeTestApp } from "../../test/support.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { InfoRoutes } from "./routes.ts"

const serverWith = (env: Record<string, string>) =>
  HttpRouter.serve(InfoRoutes.pipe(Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))))).pipe(
    Layer.provideMerge(BunHttpServer.layer({ port: 0 })),
    Layer.provideMerge(makeTestApp(PhotoStore.layerMemory)),
  )

const info = Effect.gen(function* () {
  const { address } = yield* HttpServer.HttpServer
  // No credentials and an Origin header: the endpoint needs neither.
  const res = yield* Effect.promise(() => fetch(`${HttpServer.formatAddress(address).replace(/\/$/, "")}/api/info`))
  return { status: res.status, body: Schema.decodeUnknownSync(ServerInfo)(yield* Effect.promise(() => res.json())) }
})

it.effect("GET /api/info: the configured name, no auth", () =>
  Effect.gen(function* () {
    expect(yield* info).toEqual({
      status: 200,
      body: { app: "nawah", name: "Acme", rules: OPEN_RULES, needsSetup: false, accountDeletion: true },
    })
  }).pipe(Effect.provide(serverWith({ NAWAH_SERVER_NAME: "Acme" }))),
)

it.effect("GET /api/info: name is null when unset", () =>
  Effect.gen(function* () {
    expect(yield* info).toEqual({
      status: 200,
      body: { app: "nawah", name: null, rules: OPEN_RULES, needsSetup: false, accountDeletion: true },
    })
  }).pipe(Effect.provide(serverWith({}))),
)
