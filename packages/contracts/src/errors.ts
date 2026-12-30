import { Effect, Schema, SchemaGetter } from "effect"

/**
 * Known failures of Approvals and Bot actions, in English. The error carries the code too, so the app says it in its own
 * language; an app that doesn't know the code shows the message.
 */
export const FAILURES = {
  "computer-offline": "Your computer is offline",
  "computer-silent": "Your computer didn't answer",
  "approval-closed": "This request was already answered or has expired",
  "approval-not-yours": "Only the person this Bot is waiting for can answer",
  "approval-not-visible": "Only the person this Bot is waiting for can see its approvals",
  "approval-needs-answers": "This request needs answers, not a decision",
  "approval-no-questions": "This request has no questions to answer",
  "approval-exact-only": "Only this exact request can always be allowed",
  "approval-once-only": "This computer didn't send the whole request, so it can only be allowed once",
  "approval-not-taken": "T3 didn't take the answer",
  "bot-starting": "The Bot is still starting, try again in a moment",
  "bot-working-here": "The Bot is still working here; stop it first",
  "bot-not-there": "The Bot isn't in that conversation any more",
  "bot-cant-post": "The Bot can't post there any more",
  "bot-not-yours": "This Bot isn't yours",
  "group-hidden": "Its Group is hidden in this workspace",
  "automation-deleted": "The automation was deleted",
  "turn-not-yours": "This isn't your turn",
  "chat-not-yours": "This isn't your chat",
  "rules-not-yours": "Only the Bot's owner can see or change its rules",
  "chat-request-waiting": "They haven't accepted your chat yet",
  "chat-request-open": "Accept the chat first",
  "against-rules": "This breaks the server's rules. Change it and try again.",
  "filter-owner-only": "Only the server's owner can change its words and links",
  "filter-too-short": "Write a word of two letters or more, or a link",
  "filter-full": "The list is full. Remove a word or link first.",
  // An app from before the question shows this as it is.
  "bot-consent":
    "Update Nawah to write to this Bot. It now asks you first, because the Bot sends what you write to an AI company.",
  "bot-consent-changed": "The AI company changed in the meantime. Look at it again",
  "agree-first":
    "Before you post, agree to this server's Terms and Community Rules. If you don't see them, update Nawah.",
  suspended: "Your account is suspended, so you can only read. Settings says why and until when.",
  "report-open": "You already reported this. You'll hear the result in your Inbox.",
  "report-limit":
    "You sent many reports today. Try again tomorrow. If a child is in danger, you can still report that.",
  "reports-closed": "Nobody answers reports on this server",
  "report-own": "You can't report yourself or what is yours",
  "report-not-yours": "Only the server's owner and the people they trust can see reports",
  "report-owner-only": "Only the server's owner can do this",
  "report-about-owner": "Only the server's owner can answer a report about them",
  "report-owner-safe": "The server's owner can't be suspended or banned",
  "report-self": "You can't do this to yourself",
  "report-closed": "Someone answered this already",
  "report-gone": "It isn't there any more",
  "report-wrong-action": "That doesn't fit what was reported",
  "report-needs-reason": "Write a reason. The person reads it.",
  "already-banned": "They are banned already",
  "appeal-over": "This can't be appealed any more",
  "policies-changed": "This server's Terms changed. Read them again, then agree.",
} as const
export type FailureCode = keyof typeof FAILURES
/** The fields of a known failure: `new Invalid(known("computer-offline"))`. */
export const known = (code: FailureCode) => ({ code, message: FAILURES[code] })

/** A `FailureCode`, or one from a newer server. */
const code = Schema.optionalKey(Schema.String)

export class Unauthenticated extends Schema.TaggedError<Unauthenticated>()("Unauthenticated", {}) {}

export class Forbidden extends Schema.TaggedError<Forbidden>()("Forbidden", {
  message: Schema.String,
  code,
}) {}

export class NotFound extends Schema.TaggedError<NotFound>()("NotFound", {
  what: Schema.String,
  id: Schema.String,
}) {}

/** Input failed a business rule the schema can't express. */
export class Invalid extends Schema.TaggedError<Invalid>()("Invalid", {
  message: Schema.String,
  code,
}) {}

export class Conflict extends Schema.TaggedError<Conflict>()("Conflict", {
  message: Schema.String,
  code,
}) {}

export class RateLimited extends Schema.TaggedError<RateLimited>()("RateLimited", {
  retryAfterMs: Schema.Number,
}) {}

export class ConnectorOffline extends Schema.TaggedError<ConnectorOffline>()("ConnectorOffline", {
  connectorId: Schema.String,
}) {}

/**
 * The text has a word or link this server doesn't allow (specs/safety/FILTER-AND-BLOCK.md). It never says which.
 * `AgainstRulesWire` is how it travels.
 */
export class AgainstRules extends Schema.TaggedError<AgainstRules>()("AgainstRules", {
  message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(FAILURES["against-rules"]))),
}) {}

/**
 * An app from before `AgainstRules` can't read an answer with a tag it doesn't know, and would show no words for it. So it
 * travels as an `Invalid` with a code: that app shows its message, and this one reads it back.
 */
const AgainstRulesWire: Schema.Codec<
  AgainstRules,
  { readonly _tag: "Invalid"; readonly message: string; readonly code: "against-rules" }
> = Schema.Struct({
  _tag: Schema.Literal("Invalid"),
  message: Schema.String,
  code: Schema.Literal("against-rules"),
}).pipe(
  Schema.decodeTo(AgainstRules, {
    decode: SchemaGetter.transform(({ message }) => ({ _tag: "AgainstRules" as const, message })),
    encode: SchemaGetter.transform(({ message }) => ({
      _tag: "Invalid" as const,
      message,
      code: "against-rules" as const,
    })),
  }),
)

/** Every error a client RPC may fail with. `AgainstRules` before `Invalid`, which could read it too. */
export const ApiError = Schema.Union([
  Unauthenticated,
  Forbidden,
  NotFound,
  AgainstRulesWire,
  Invalid,
  Conflict,
  RateLimited,
])
export type ApiError = typeof ApiError.Type
