import { Effect } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { cappedText } from "../connections/http.ts"
import { makeDispatch } from "./AutomationScheduler.ts"
import { AutomationService, MAX_WEBHOOK_BODY } from "./AutomationService.ts"

/**
 * `POST /api/hooks/automations/:id/:secret`: wakes the automation's Bot with the body (text or JSON, at most 64 KB)
 * as the run's payload. 202 when queued; 404 for an unknown id or a wrong secret (alike, so ids leak nothing); 409
 * when the automation is off; 413 for a body too large; 429 within 10 s of the last accepted call.
 */
const hook = Effect.gen(function* () {
  const { id, secret } = yield* HttpRouter.params
  if (!id || !secret) return HttpServerResponse.empty({ status: 404 })
  const automations = yield* AutomationService
  // A stranger's body is never read: the id and secret first, then at most MAX_WEBHOOK_BODY bytes of it.
  if (!(yield* automations.knowsWebhook(id, secret))) return HttpServerResponse.empty({ status: 404 })
  const body = yield* cappedText(MAX_WEBHOOK_BODY)
  if (body === null) return HttpServerResponse.empty({ status: 413 })
  const { result } = yield* automations.webhook(id, secret, body)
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
