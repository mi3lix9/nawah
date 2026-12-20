import { Effect } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { makeDispatch } from "./AutomationScheduler.ts"
import { AutomationService, MAX_WEBHOOK_BODY } from "./AutomationService.ts"

/**
 * `POST /api/hooks/automations/:id/:secret`: wakes the automation's Bot with the body (text or JSON, at most 64 KB)
 * as the run's payload. 202 when queued; 404 for an unknown id or a wrong secret (alike, so ids leak nothing); 409
 * when the automation is off; 413 for a body too large; 429 within 10 s of the last accepted call.
 */
const hook = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const { id, secret } = yield* HttpRouter.params
  if (!id || !secret) return HttpServerResponse.empty({ status: 404 })
  if (Number(request.headers["content-length"] ?? 0) > MAX_WEBHOOK_BODY)
    return HttpServerResponse.empty({ status: 413 })
  const body = yield* request.text.pipe(Effect.orElseSucceed(() => ""))
  if (new TextEncoder().encode(body).length > MAX_WEBHOOK_BODY) return HttpServerResponse.empty({ status: 413 })
  const { result } = yield* (yield* AutomationService).webhook(id, secret, body)
  switch (result) {
    case "accepted":
      // Handed to the Bot now rather than on the scheduler's next round.
      yield* (yield* makeDispatch).pipe(Effect.ignoreCause, Effect.forkDetach)
      return HttpServerResponse.empty({ status: 202 })
    case "rate-limited":
      return HttpServerResponse.empty({ status: 429, headers: { "retry-after": "10" } })
    case "off":
      return HttpServerResponse.empty({ status: 409 })
    case "not-found":
      return HttpServerResponse.empty({ status: 404 })
  }
})

export const AutomationRoutes = HttpRouter.add("POST", "/api/hooks/automations/:id/:secret", hook)
