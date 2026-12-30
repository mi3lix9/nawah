import { RELAY_PATH, RelayPhone, RelayRegister } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { clientIp, fail, jsonBody } from "../connections/http.ts"
import { InboundSettings } from "../connections/InboundSettings.ts"
import { slidingLimiter } from "../connections/limiter.ts"
import { now } from "../util.ts"
import { PushRelay, RELAY_LIMITS } from "./PushRelay.ts"
import { PushKeysRef } from "./settings.ts"

const HOUR = 3_600_000
const empty = HttpServerResponse.empty({ status: 204 })
const invalid = fail(400, "Invalid", "That isn't what this address takes")
const later = (status: number, afterMs: number) =>
  fail(status, "RateLimited", "Try again later", { "retry-after": String(Math.max(1, Math.ceil(afterMs / 1000))) })

/**
 * The relay's three calls (specs/bot-summaries/PUSH.md). No sign-in: a phone's token and its address are both secrets.
 * On a server that isn't a relay they don't exist.
 */
export const PushRelayRoutes = Layer.unwrap(
  Effect.gen(function* () {
    const { runRelay } = yield* PushKeysRef
    if (!runRelay) return Layer.empty
    const relay = yield* PushRelay
    const { trustProxy } = yield* InboundSettings
    const perIp = slidingLimiter(RELAY_LIMITS.registrationsPerHour, HOUR)
    const sendsPerIp = slidingLimiter(RELAY_LIMITS.sendsPerMinute, 60_000)

    const register = Effect.gen(function* () {
      const phone = yield* jsonBody(RelayRegister)
      if (phone === null) return invalid
      const ip = yield* clientIp(trustProxy)
      const t = yield* now
      if (!perIp.hit(ip, t)) return later(429, perIp.wait(ip, t))
      return HttpServerResponse.jsonUnsafe({ address: yield* relay.register(phone) } satisfies RelayPhone)
    })
    const send = Effect.gen(function* () {
      const to = yield* jsonBody(RelayPhone)
      if (to === null) return invalid
      const ip = yield* clientIp(trustProxy)
      const t = yield* now
      if (!sendsPerIp.hit(ip, t)) return later(429, sendsPerIp.wait(ip, t))
      const said = yield* relay.send(to.address)
      switch (said._tag) {
        case "sent":
          return empty
        case "gone":
          return fail(410, "NotFound", "That phone is gone")
        case "limited":
          return later(429, said.afterMs)
        case "retry":
          return later(503, said.afterMs)
        case "refused":
          yield* Effect.logWarning("A relayed notification was refused").pipe(
            Effect.annotateLogs({ reason: said.reason }),
          )
          return fail(422, "Invalid", "The phone's push service refused it")
      }
    })
    const forget = Effect.gen(function* () {
      const to = yield* jsonBody(RelayPhone)
      if (to === null) return invalid
      yield* relay.forget(to.address)
      return empty
    })
    return Layer.mergeAll(
      HttpRouter.add("POST", `${RELAY_PATH}/register`, register),
      HttpRouter.add("POST", `${RELAY_PATH}/send`, send),
      HttpRouter.add("POST", `${RELAY_PATH}/forget`, forget),
    )
  }),
)
