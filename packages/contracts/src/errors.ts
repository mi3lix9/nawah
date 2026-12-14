import { Schema } from "effect"

export class Unauthenticated extends Schema.TaggedError<Unauthenticated>()("Unauthenticated", {}) {}

export class Forbidden extends Schema.TaggedError<Forbidden>()("Forbidden", {
  message: Schema.String,
}) {}

export class NotFound extends Schema.TaggedError<NotFound>()("NotFound", {
  what: Schema.String,
  id: Schema.String,
}) {}

/** Input failed a business rule the schema can't express. */
export class Invalid extends Schema.TaggedError<Invalid>()("Invalid", {
  message: Schema.String,
}) {}

export class Conflict extends Schema.TaggedError<Conflict>()("Conflict", {
  message: Schema.String,
}) {}

export class RateLimited extends Schema.TaggedError<RateLimited>()("RateLimited", {
  retryAfterMs: Schema.Number,
}) {}

export class ConnectorOffline extends Schema.TaggedError<ConnectorOffline>()("ConnectorOffline", {
  connectorId: Schema.String,
}) {}

/** Every error a client RPC may fail with. */
export const ApiError = Schema.Union([Unauthenticated, Forbidden, NotFound, Invalid, Conflict, RateLimited])
export type ApiError = typeof ApiError.Type
