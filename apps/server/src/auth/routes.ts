import {
  DisplayName,
  Email,
  Handle,
  normalizeHandle,
  Password,
  SessionResponse,
  SignInRequest,
  SignUpRequest,
  TicketResponse,
} from "@nawah/contracts"
import { Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { deviceLabel } from "../util.ts"
import { AuthService } from "./AuthService.ts"

/** `field` names the sign-up field at fault, so a client can show the words under it. */
const fail = (status: number, error: string, message: string, field?: string) =>
  HttpServerResponse.jsonUnsafe({ error, message, ...(field ? { field } : {}) }, { status })

/** Trimmed email and name, any-case handle lowercased; an empty handle is left out (the server picks one). */
const normalizeSignUp = (raw: unknown) => {
  if (typeof raw !== "object" || raw === null) return raw
  const b: Record<string, unknown> = { ...raw }
  if (typeof b["email"] === "string") b["email"] = b["email"].trim()
  if (typeof b["displayName"] === "string") b["displayName"] = b["displayName"].trim()
  if (typeof b["handle"] === "string") b["handle"] = normalizeHandle(b["handle"])
  if (b["handle"] === "" || b["handle"] === null) delete b["handle"]
  return b
}

const SIGN_UP_RULES = [
  ["email", Email, "Enter a valid email, like name@example.com."],
  ["password", Password, "Use a password of 8 to 200 characters."],
  ["handle", Schema.optional(Handle), "Use a handle of 3 to 30 letters, digits or _."],
  ["displayName", DisplayName, "Enter a display name of up to 60 characters."],
] as const

/** The first sign-up field that breaks its rule, with words for it. */
const badSignUpField = (body: unknown) => {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>
  for (const [field, schema, message] of SIGN_UP_RULES) {
    if (Schema.decodeUnknownOption(schema as Schema.Codec<unknown>)(b[field])._tag === "None") return { field, message }
  }
  return { field: undefined, message: "Invalid sign-up details" }
}

const bearer = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const match = /^Bearer (.+)$/.exec(request.headers["authorization"] ?? "")
  return match?.[1] ?? null
})

const device = Effect.map(HttpServerRequest.HttpServerRequest, (r) => deviceLabel(r.headers["user-agent"]))

const signUp = Effect.gen(function* () {
  const auth = yield* AuthService
  const request = yield* HttpServerRequest.HttpServerRequest
  // A body that doesn't match its schema is the caller's mistake: 400 naming the field, never a 500.
  const body = normalizeSignUp(yield* request.json.pipe(Effect.orElseSucceed(() => null)))
  const req = Schema.decodeUnknownOption(SignUpRequest)(body)
  if (req._tag === "None") {
    const bad = badSignUpField(body)
    return fail(400, "Invalid", bad.message, bad.field)
  }
  const session = yield* auth.signUp(req.value, yield* device)
  return yield* HttpServerResponse.schemaJson(SessionResponse)(session)
}).pipe(
  Effect.catchTag("Taken", (e) =>
    Effect.succeed(
      e.field === "email"
        ? fail(409, "Conflict", "That email already has an account. Sign in instead.", "email")
        : fail(409, "Conflict", "That handle is taken. Try another.", "handle"),
    ),
  ),
)

const signIn = Effect.gen(function* () {
  const auth = yield* AuthService
  const request = yield* HttpServerRequest.HttpServerRequest
  const body = yield* request.json.pipe(Effect.orElseSucceed(() => null))
  const req = Schema.decodeUnknownOption(SignInRequest)(body)
  if (req._tag === "None") {
    const email = (body as { email?: unknown } | null)?.email
    // A valid email with a password no account can have (under 8) is just a wrong password.
    return Schema.decodeUnknownOption(Email)(email)._tag === "Some"
      ? fail(401, "Unauthenticated", "Wrong email or password")
      : fail(400, "Invalid", "Enter a valid email, like name@example.com.", "email")
  }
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
