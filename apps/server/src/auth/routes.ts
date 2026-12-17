import { SessionResponse, SignInRequest, SignUpRequest, TicketResponse } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { deviceLabel } from "../util.ts"
import { AuthService } from "./AuthService.ts"

const fail = (status: number, error: string, message: string) =>
  HttpServerResponse.jsonUnsafe({ error, message }, { status })

const bearer = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const match = /^Bearer (.+)$/.exec(request.headers["authorization"] ?? "")
  return match?.[1] ?? null
})

const device = Effect.map(HttpServerRequest.HttpServerRequest, (r) => deviceLabel(r.headers["user-agent"]))

const signUp = Effect.gen(function* () {
  const auth = yield* AuthService
  // A body that doesn't match its schema is the caller's mistake: 400, never a 500.
  const req = yield* Effect.option(HttpServerRequest.schemaBodyJson(SignUpRequest))
  if (req._tag === "None") return fail(400, "Invalid", "Invalid sign-up details")
  const session = yield* auth.signUp(req.value, yield* device)
  return yield* HttpServerResponse.schemaJson(SessionResponse)(session)
}).pipe(Effect.catchTag("Conflict", (e) => Effect.succeed(fail(409, "Conflict", e.message))))

const signIn = Effect.gen(function* () {
  const auth = yield* AuthService
  const req = yield* Effect.option(HttpServerRequest.schemaBodyJson(SignInRequest))
  if (req._tag === "None") return fail(400, "Invalid", "Invalid sign-in details")
  const session = yield* auth.signIn(req.value, yield* device)
  return yield* HttpServerResponse.schemaJson(SessionResponse)(session)
}).pipe(
  // The same answer for a wrong email and a wrong password.
  Effect.catchTag("Unauthenticated", () => Effect.succeed(fail(401, "Unauthenticated", "Wrong email or password"))),
)

const signOut = Effect.gen(function* () {
  const auth = yield* AuthService
  const token = yield* bearer
  if (token) yield* auth.signOut(token)
  return HttpServerResponse.empty({ status: 204 })
})

const wsTicket = Effect.gen(function* () {
  const auth = yield* AuthService
  const token = yield* bearer
  if (!token) return fail(401, "Unauthenticated", "Missing session")
  return yield* HttpServerResponse.schemaJson(TicketResponse)({ ticket: yield* auth.issueTicket(token) })
}).pipe(
  Effect.catchTag("Unauthenticated", () => Effect.succeed(fail(401, "Unauthenticated", "Invalid or expired session"))),
)

export const AuthRoutes = Layer.mergeAll(
  HttpRouter.add("POST", "/api/auth/sign-up", signUp),
  HttpRouter.add("POST", "/api/auth/sign-in", signIn),
  HttpRouter.add("POST", "/api/auth/sign-out", signOut),
  HttpRouter.add("POST", "/api/auth/ws-ticket", wsTicket),
)
