import {
  BannedAnswer,
  BannedAppeal,
  DisplayName,
  Email,
  FAILURES,
  EmailCodeRequest,
  Handle,
  normalizeHandle,
  Password,
  ResetPasswordRequest,
  SessionResponse,
  SignInRequest,
  SignUpRequest,
  TicketResponse,
} from "@nawah/contracts"
import { Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { clientIp } from "../connections/http.ts"
import { InboundSettings } from "../connections/InboundSettings.ts"
import { ReportService } from "../reports/ReportService.ts"
import { banOf } from "../reports/rows.ts"
import { deviceLabel } from "../util.ts"
import { Admission } from "./Admission.ts"
import { AuthService, normalEmail, type Refused } from "./AuthService.ts"
import { EmailCodes } from "./EmailCodes.ts"

/** `field` names the sign-up field at fault, so a client can show the words under it. */
export const fail = (status: number, error: string, message: string, field?: string) =>
  HttpServerResponse.jsonUnsafe({ error, message, ...(field ? { field } : {}) }, { status })

const refused = (e: Refused) =>
  Effect.succeed(
    e.ban
      ? HttpServerResponse.jsonUnsafe({ error: "Forbidden", message: e.message, ban: e.ban }, { status: 403 })
      : fail(403, "Forbidden", e.message, e.field),
  )

/** A form sends every field: codes trimmed, blank ones left out. */
const trimCodes = (raw: unknown) => {
  if (typeof raw !== "object" || raw === null) return raw
  const b: Record<string, unknown> = { ...raw }
  for (const key of ["inviteCode", "emailCode", "setupCode"]) {
    const code = b[key]
    if (typeof code === "string") b[key] = code.trim()
    if (b[key] === "" || code === null) delete b[key]
  }
  return b
}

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
  ["inviteCode", Schema.optional(SignUpRequest.fields.inviteCode), "This invite doesn't work. Ask for a new one."],
  ["emailCode", Schema.optional(SignUpRequest.fields.emailCode), "Enter the six digits from the email."],
  ["setupCode", Schema.optional(SignUpRequest.fields.setupCode), "That setup code is too long."],
] as const

/** The first sign-up field that breaks its rule, with words for it. */
const badSignUpField = (body: unknown) => {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>
  for (const [field, schema, message] of SIGN_UP_RULES) {
    if (Schema.decodeUnknownOption(schema as Schema.Codec<unknown>)(b[field])._tag === "None") return { field, message }
  }
  return { field: undefined, message: "Invalid sign-up details" }
}

export const bearer = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const match = /^Bearer (.+)$/.exec(request.headers["authorization"] ?? "")
  return match?.[1] ?? null
})

const device = Effect.map(HttpServerRequest.HttpServerRequest, (r) => deviceLabel(r.headers["user-agent"]))

const signUp = Effect.gen(function* () {
  const admission = yield* Admission
  const request = yield* HttpServerRequest.HttpServerRequest
  // A body that doesn't match its schema is the caller's mistake: 400 naming the field, never a 500.
  const body = normalizeSignUp(trimCodes(yield* request.json.pipe(Effect.orElseSucceed(() => null))))
  const req = Schema.decodeUnknownOption(SignUpRequest)(body)
  if (req._tag === "None") {
    const bad = badSignUpField(body)
    return fail(400, "Invalid", bad.message, bad.field)
  }
  const session = yield* admission.signUp(req.value, yield* device)
  return yield* HttpServerResponse.schemaJson(SessionResponse)(session)
}).pipe(
  Effect.catchTags({
    Taken: (e) =>
      Effect.succeed(
        e.field === "email"
          ? fail(409, "Conflict", "That email already has an account. Sign in instead.", "email")
          : fail(409, "Conflict", "That handle is taken. Try another.", "handle"),
      ),
    Refused: refused,
  }),
)

const signIn = Effect.gen(function* () {
  const admission = yield* Admission
  const request = yield* HttpServerRequest.HttpServerRequest
  const body = trimCodes(yield* request.json.pipe(Effect.orElseSucceed(() => null)))
  const req = Schema.decodeUnknownOption(SignInRequest)(body)
  if (req._tag === "None") {
    const email = (body as { email?: unknown } | null)?.email
    // A valid email with a password no account can have (under 8) is just a wrong password.
    return Schema.decodeUnknownOption(Email)(email)._tag === "Some"
      ? fail(401, "Unauthenticated", "Wrong email or password")
      : fail(400, "Invalid", "Enter a valid email, like name@example.com.", "email")
  }
  const session = yield* admission.signIn(req.value, yield* device)
  return yield* HttpServerResponse.schemaJson(SessionResponse)(session)
}).pipe(
  // The same answer for a wrong email and a wrong password.
  Effect.catchTags({
    Unauthenticated: () => Effect.succeed(fail(401, "Unauthenticated", "Wrong email or password")),
    Refused: refused,
  }),
)

const emailCode = Effect.gen(function* () {
  const codes = yield* EmailCodes
  const request = yield* HttpServerRequest.HttpServerRequest
  const req = Schema.decodeUnknownOption(EmailCodeRequest)(yield* request.json.pipe(Effect.orElseSucceed(() => null)))
  if (req._tag === "None") return fail(400, "Invalid", "Enter a valid email, like name@example.com.", "email")
  const { trustProxy } = yield* InboundSettings
  yield* codes.request(normalEmail(req.value.email), req.value.purpose, yield* clientIp(trustProxy))
  // The same whether or not a code went out.
  return HttpServerResponse.empty({ status: 204 })
}).pipe(
  Effect.catchTags({
    Invalid: (e) => Effect.succeed(fail(400, "Invalid", e.message)),
    RateLimited: () => Effect.succeed(fail(429, "RateLimited", "Too many codes asked for. Try again in an hour.")),
  }),
)

const resetPassword = Effect.gen(function* () {
  const admission = yield* Admission
  const request = yield* HttpServerRequest.HttpServerRequest
  const body = yield* request.json.pipe(Effect.orElseSucceed(() => null))
  const req = Schema.decodeUnknownOption(ResetPasswordRequest)(body)
  if (req._tag === "None") {
    const b = (body ?? {}) as { email?: unknown; password?: unknown }
    if (!Schema.is(Email)(b.email)) return fail(400, "Invalid", "Enter a valid email, like name@example.com.", "email")
    return Schema.is(Password)(b.password)
      ? fail(400, "Invalid", "Enter the six digits from the email.", "emailCode")
      : fail(400, "Invalid", "Use a password of 8 to 200 characters.", "password")
  }
  const session = yield* admission.resetPassword(req.value, yield* device)
  return yield* HttpServerResponse.schemaJson(SessionResponse)(session)
}).pipe(
  Effect.catchTags({
    Unauthenticated: () => Effect.succeed(fail(401, "Unauthenticated", "Your password changed again. Sign in.")),
    Refused: refused,
  }),
)

/** `POST /api/auth/appeal`: the one appeal of someone banned, who has no session to make it with. */
const appeal = Effect.gen(function* () {
  const auth = yield* AuthService
  const reports = yield* ReportService
  const request = yield* HttpServerRequest.HttpServerRequest
  const req = Schema.decodeUnknownOption(BannedAppeal)(yield* request.json.pipe(Effect.orElseSucceed(() => null)))
  if (req._tag === "None") return fail(400, "Invalid", "Write why the decision is wrong.")
  const { personId } = yield* auth.verifyPassword(req.value.email, req.value.password)
  const ban = yield* banOf(personId)
  // Not banned (any more): they can sign in.
  if (ban === null) return yield* HttpServerResponse.schemaJson(BannedAnswer)({ ban: null })
  return yield* HttpServerResponse.schemaJson(BannedAnswer)({
    ban: yield* reports.appeal(personId, ban.id, req.value.text),
  })
}).pipe(
  Effect.catchTags({
    Unauthenticated: () => Effect.succeed(fail(401, "Unauthenticated", "Wrong email or password")),
    Forbidden: (e) => Effect.succeed(fail(403, "Forbidden", e.message)),
    NotFound: () => Effect.succeed(fail(404, "NotFound", FAILURES["appeal-over"])),
  }),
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
  HttpRouter.add("POST", "/api/auth/appeal", appeal),
  HttpRouter.add("POST", "/api/auth/sign-out", signOut),
  HttpRouter.add("POST", "/api/auth/ws-ticket", wsTicket),
  HttpRouter.add("POST", "/api/auth/email-code", emailCode),
  HttpRouter.add("POST", "/api/auth/reset-password", resetPassword),
)
