import { InviteCard } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { ServerConfig } from "../config/ServerConfig.ts"
import { clientIp, fail } from "../connections/http.ts"
import { InboundSettings } from "../connections/InboundSettings.ts"
import { slidingLimiter } from "../connections/limiter.ts"
import { now } from "../util.ts"
import { GroupInvites, type InvitePage } from "./GroupInvites.ts"
import { PhotoStore, photoType } from "./PhotoStore.ts"

/** Invite pages and their photos, for each address. Enough for an office behind one address. */
export const INVITE_LIMIT = { requests: 120, windowMs: 60_000 }

const toCard = (page: InvitePage, code: string, publicUrl: string): InviteCard => {
  if (page.why !== null) return { _tag: "Dead", why: page.why }
  const url = (of: "group" | "person", photo: { version: number } | null) =>
    photo === null
      ? null
      : `${publicUrl.replace(/\/$/, "")}/api/invite/photo?code=${encodeURIComponent(code)}&of=${of}&v=${photo.version}`
  const { group, invitedBy, expiresAt } = page
  return {
    _tag: "Works",
    group: { ...group, photo: url("group", group.photo) },
    invitedBy: invitedBy && { ...invitedBy, photo: url("person", invitedBy.photo) },
    expiresAt,
  }
}

/** No auth: the page of an invite link, before sign-in. Nothing is cached, so a stopped link is dead at once. */
export const InviteRoutes = Layer.unwrap(
  Effect.gen(function* () {
    const { publicUrl } = yield* ServerConfig
    const perIp = slidingLimiter(INVITE_LIMIT.requests, INVITE_LIMIT.windowMs)

    const limited = <E, R>(
      answer: (query: URLSearchParams) => Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
    ) =>
      Effect.gen(function* () {
        const { trustProxy } = yield* InboundSettings
        if (!perIp.hit(yield* clientIp(trustProxy), yield* now))
          return fail(429, "RateLimited", "Too many requests, wait a minute", { "retry-after": "60" })
        const request = yield* HttpServerRequest.HttpServerRequest
        return yield* answer(new URL(request.url, "http://localhost").searchParams)
      })

    const card = limited((query) =>
      Effect.gen(function* () {
        const code = query.get("code") ?? ""
        const page = yield* (yield* GroupInvites).page(code)
        return yield* HttpServerResponse.schemaJson(InviteCard)(toCard(page, code, publicUrl), {
          headers: { "cache-control": "no-store" },
        }).pipe(Effect.orDie)
      }),
    )

    const photo = limited((query) =>
      Effect.gen(function* () {
        const page = yield* (yield* GroupInvites).page(query.get("code") ?? "")
        const found = page.why !== null ? null : query.get("of") === "person" ? page.invitedBy?.photo : page.group.photo
        const bytes = found ? yield* (yield* PhotoStore).get(found.key) : null
        const contentType = bytes && photoType(bytes)
        if (!bytes || !contentType) return HttpServerResponse.empty({ status: 404 })
        return HttpServerResponse.uint8Array(bytes, {
          contentType,
          headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
        })
      }),
    )

    return Layer.mergeAll(HttpRouter.add("GET", "/api/invite", card), HttpRouter.add("GET", "/api/invite/photo", photo))
  }),
)
