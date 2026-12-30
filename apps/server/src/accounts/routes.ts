import { DeleteAccountRequest } from "@nawah/contracts"
import { Effect, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { AuthService } from "../auth/AuthService.ts"
import { bearer, fail } from "../auth/routes.ts"
import { clientIp } from "../connections/http.ts"
import { InboundSettings } from "../connections/InboundSettings.ts"
import { AccountDeletion } from "./AccountDeletion.ts"

/**
 * `POST /api/account/delete`. Over HTTP, not the socket: the deletion closes that. A session alone is never enough.
 */
const deleteAccount = Effect.gen(function* () {
  const deletion = yield* AccountDeletion
  const auth = yield* AuthService
  const request = yield* HttpServerRequest.HttpServerRequest
  const req = Schema.decodeUnknownOption(DeleteAccountRequest)(
    yield* request.json.pipe(Effect.orElseSucceed(() => null)),
  )
  if (req._tag === "None") return fail(400, "Invalid", "Enter your password.", "password")
  const { email, password } = req.value
  if (email === undefined) {
    const token = yield* bearer
    if (!token) return fail(401, "Unauthenticated", "Missing session")
    const me = yield* auth.authenticate(token).pipe(Effect.option)
    if (me._tag === "None") return fail(401, "Unauthenticated", "Invalid or expired session")
    yield* deletion.deleteMine(me.value, password)
  } else {
    const { trustProxy } = yield* InboundSettings
    yield* deletion.deleteByEmail(email, password, yield* clientIp(trustProxy))
  }
  return HttpServerResponse.empty({ status: 204 })
}).pipe(
  Effect.catchTags({
    Unauthenticated: () => Effect.succeed(fail(401, "WrongPassword", "Wrong email or password", "password")),
    Conflict: (e) => Effect.succeed(fail(409, "Conflict", e.message)),
    RateLimited: () => Effect.succeed(fail(429, "RateLimited", "Too many tries. Wait a few minutes, then try again.")),
  }),
)

export const AccountRoutes = HttpRouter.add("POST", "/api/account/delete", deleteAccount)
