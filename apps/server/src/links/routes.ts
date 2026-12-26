import { PageMeta } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { ServerConfig } from "../config/ServerConfig.ts"
import { PhotoStore, photoType } from "../groups/PhotoStore.ts"
import { PageMetas, toPageMeta } from "./PageMetas.ts"

/** Crawlers and CDNs may keep a card for 10 minutes: a renamed channel shows its new name soon after. */
const CACHE = "public, max-age=600"

const pathParam = Effect.map(
  HttpServerRequest.HttpServerRequest,
  (request) => new URL(request.url, "http://localhost").searchParams.get("path") ?? "",
)

/** No auth: the web app's server asks it for every shared link (`routes/_middleware.ts` in apps/one). */
export const LinkRoutes = Layer.unwrap(
  Effect.gen(function* () {
    const { publicUrl } = yield* ServerConfig
    const meta = Effect.gen(function* () {
      const path = yield* pathParam
      const card = yield* (yield* PageMetas).card(path)
      if (card === null) return HttpServerResponse.empty({ status: 404 })
      return yield* HttpServerResponse.schemaJson(PageMeta)(toPageMeta(card, path, publicUrl), {
        headers: { "cache-control": card.fresh ? "no-store" : CACHE },
      }).pipe(Effect.orDie)
    })
    const photo = Effect.gen(function* () {
      const card = yield* (yield* PageMetas).card(yield* pathParam)
      const bytes = card?.photo ? yield* (yield* PhotoStore).get(card.photo.key) : null
      const contentType = bytes && photoType(bytes)
      if (!bytes || !contentType) return HttpServerResponse.empty({ status: 404 })
      return HttpServerResponse.uint8Array(bytes, {
        contentType,
        headers: {
          "cache-control": card?.fresh ? "no-store" : "public, max-age=86400",
          "x-content-type-options": "nosniff",
        },
      })
    })
    return Layer.mergeAll(HttpRouter.add("GET", "/api/og", meta), HttpRouter.add("GET", "/api/og/photo", photo))
  }),
)
