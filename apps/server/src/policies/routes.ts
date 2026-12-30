import { noticeAhead, PolicyDoc, PolicyLang, PolicyPage } from "@nawah/contracts"
import { policyDoc } from "@nawah/contracts/policies"
import { Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { now } from "../util.ts"

const isPage = Schema.is(PolicyPage)
const isLang = Schema.is(PolicyLang)

/** `GET /api/policies/<page>?lang=`, no auth: 404 without policies (specs/policies/SPEC.md §2). */
export const PolicyRoutes = Layer.unwrap(
  Effect.gen(function* () {
    const { policies } = yield* OwnerSettingsRef
    const page = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest
      const url = new URL(request.url, "http://localhost")
      const name = url.pathname.split("/").at(-1)
      const lang = url.searchParams.get("lang")
      if (policies === null || !isPage(name)) return HttpServerResponse.empty({ status: 404 })
      return yield* HttpServerResponse.schemaJson(PolicyDoc)(
        policyDoc(name, policies.facts, isLang(lang) ? lang : "en", noticeAhead(policies.notice, yield* now)),
      ).pipe(Effect.orDie)
    })
    return HttpRouter.add("GET", "/api/policies/:page", page)
  }),
)
