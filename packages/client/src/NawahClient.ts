import { failureWords } from "./failureWords.ts"
import { thingWords } from "./groupRefusals.ts"
import { tClient } from "./messages.ts"
import {
  type AgentRpcs,
  type ApiError,
  type ChatRpcs,
  type ConsentRpcs,
  type ReportRpcs,
  MyDecision,
  type EmailCodePurpose,
  type InviteCard,
  type LiveEvent,
  type Media,
  type MediaId,
  type MediaUpload,
  type NawahRpcs,
  type PageMeta,
  type Person,
  type PolicyAgreement,
  type PolicyDoc,
  type PolicyLang,
  type PolicyPage,
  type PushRpcs,
  type ServerInfo,
  type SummaryEvent,
  known,
  SummaryRpcs,
} from "@nawah/contracts"
import { Context, Effect, Schema, Stream } from "effect"
import type { Rpc, RpcGroup } from "effect/rpc"

/** Seven groups (one would pass TypeScript's depth limit) on one socket. */
type Rpcs =
  | RpcGroup.Rpcs<typeof NawahRpcs>
  | RpcGroup.Rpcs<typeof AgentRpcs>
  | RpcGroup.Rpcs<typeof SummaryRpcs>
  | RpcGroup.Rpcs<typeof PushRpcs>
  | RpcGroup.Rpcs<typeof ChatRpcs>
  | RpcGroup.Rpcs<typeof ConsentRpcs>
  | RpcGroup.Rpcs<typeof ReportRpcs>
/** Every request-response RPC; `events.subscribe` goes through `live`, `summaries.subscribe` through `summaries`. */
export type ApiTag = Exclude<
  Rpcs["_tag"],
  "events.subscribe" | "stickers.changes" | "summaries.subscribe" | "reports.changes"
>
type ByTag<T extends ApiTag> = Rpc.ExtractTag<Rpcs, T>
export type ApiPayload<T extends ApiTag> = Rpc.PayloadConstructor<ByTag<T>>
export type ApiSuccess<T extends ApiTag> = Rpc.Success<ByTag<T>>

/** The socket is down or the server sent something we can't read. */
export class Offline extends Schema.TaggedError<Offline>()("Offline", { message: Schema.String }) {}

/** A sign-up field: the server names one when it refuses it. */
export const SignUpField = Schema.Literals([
  "email",
  "password",
  "handle",
  "displayName",
  "inviteCode",
  "emailCode",
  "setupCode",
])
export type SignUpField = typeof SignUpField.Type

/** Sign in or sign up failed; `message` is shown as is, under `field` when the server named one. */
/** What the auth screens act on; every other failure is only its words. */
export const AuthCode = Schema.Literals([
  "wrong-password",
  "email-taken",
  "handle-taken",
  "needs-invite",
  "needs-owner",
  "policies-changed",
  "unreachable",
])
export type AuthCode = typeof AuthCode.Type

/** `message` is in the app's language (`authFailed` in authWords.ts makes it). */
export class AuthFailed extends Schema.TaggedError<AuthFailed>()("AuthFailed", {
  message: Schema.String,
  field: Schema.optional(SignUpField),
  code: Schema.optional(AuthCode),
  /** I am banned: why, and whether I can still appeal. */
  ban: Schema.optional(MyDecision),
}) {}

/**
 * The server is older than this app: it doesn't know the call, or can't read what the call sent (`payload`: why not).
 * `message` says to update it.
 */
export class ServerOutdated extends Schema.TaggedError<ServerOutdated>()("ServerOutdated", {
  message: Schema.String,
  payload: Schema.NullOr(Schema.String),
}) {}

export type ClientFailure = ApiError | Offline | ServerOutdated

export type Call = <T extends ApiTag>(tag: T, payload: ApiPayload<T>) => Effect.Effect<ApiSuccess<T>, ClientFailure>

/** `Call` as screens have it (the app's session): a Promise that rejects with an Error carrying the failure's `_tag`. */
export type SessionCall = <T extends ApiTag>(tag: T, payload: ApiPayload<T>) => Promise<ApiSuccess<T>>

/** One element of the live stream: the socket state, or a server event. */
export type LiveSignal =
  | { readonly _tag: "Connected" }
  | { readonly _tag: "Disconnected" }
  /** The server refused the session; the stream ends after this. */
  | { readonly _tag: "Ended" }
  | { readonly _tag: "Event"; readonly event: LiveEvent }
  /** `stickers.changes`: my Stickers tab may have changed, so load it again. Never from an older server. */
  | { readonly _tag: "StickersChanged" }
  /** `reports.changes`: my status, a report I may read or a decision about me changed. Never from an older server. */
  | { readonly _tag: "ReportsChanged" }

/** One element of the summaries stream. `Subscribed`: it (re)started, so what changed before that has to be loaded. */
export type SummarySignal = { readonly _tag: "Subscribed" } | { readonly _tag: "Event"; readonly event: SummaryEvent }

/**
 * `call`, except that a SummaryRpcs call never leaves the device while `on()` is false: a server from before
 * summaries doesn't know the group, and one whose owner turned them off has nothing to say. What passes a mute works
 * without summaries.
 */
export const guardSummaries = (on: () => boolean, call: Call): Call =>
  ((tag: ApiTag, payload: never) =>
    Effect.suspend(() =>
      SummaryRpcs.requests.has(tag) && !tag.startsWith("muteExceptions.") && !on()
        ? Effect.fail(new ServerOutdated({ message: tClient("fail.outdated"), payload: null }))
        : call(tag, payload),
    )) as Call

/** Where one account's session token lives (browser storage on web, secure storage on mobile). */
export interface TokenStore {
  readonly get: Effect.Effect<string | null>
  readonly set: (token: string | null) => Effect.Effect<void>
}

export interface SignUp {
  readonly email: string
  readonly password: string
  /** Left out: the server picks one from the name or email. */
  readonly handle?: string
  readonly displayName: string
  readonly inviteCode?: string
  readonly emailCode?: string
  readonly setupCode?: string
  /** Where the server has policies (`ServerInfo.policiesVersion`). */
  readonly agreed?: PolicyAgreement
}

export interface SignIn {
  readonly email: string
  readonly password: string
  readonly inviteCode?: string
  readonly setupCode?: string
}

/** Called with the share of bytes sent, 0–1 (only where the platform reports upload progress; always once with 1 at the end). */
export type UploadProgress = (fraction: number) => void

export interface NawahClientShape {
  readonly mode: "real" | "fake"
  /** The Nawah server the connector command points at. */
  readonly serverUrl: string
  /** `GET /api/info`: the server's name and rules, before and after sign-in. An older server reads as `OPEN_RULES`. */
  readonly info: Effect.Effect<ServerInfo, Offline>
  /** One of the server's policies, signed in or out; null when it has none, or is older than them. */
  readonly policy: (page: PolicyPage, lang: PolicyLang) => Effect.Effect<PolicyDoc | null, Offline>
  /** The signed-in person from a stored session; null when there is none or the server refused it. Fails (keeping the token) on other errors. */
  readonly restore: Effect.Effect<Person | null, ClientFailure>
  readonly signIn: (input: SignIn) => Effect.Effect<Person, AuthFailed>
  readonly signUp: (input: SignUp) => Effect.Effect<Person, AuthFailed>
  /** Emails a six-digit code. Succeeds whether or not the address has an account. */
  readonly emailCode: (input: {
    readonly email: string
    readonly purpose: EmailCodePurpose
  }) => Effect.Effect<void, AuthFailed>
  /** Sets a new password with an emailed code and signs in. */
  readonly resetPassword: (input: {
    readonly email: string
    readonly code: string
    readonly password: string
  }) => Effect.Effect<Person, AuthFailed>
  /** The one appeal of a ban, by someone who can't sign in. Null: they aren't banned any more and can sign in. */
  readonly appealBan: (input: {
    readonly email: string
    readonly password: string
    readonly text: string
  }) => Effect.Effect<MyDecision | null, AuthFailed>
  /** The Group an invite code opens, before sign-in (`GET /api/og`); null when the invite doesn't work. */
  readonly invitePreview: (code: string) => Effect.Effect<PageMeta | null, Offline>
  /** The Channel an invite code opens, before sign-in; null when the invite doesn't work. */
  readonly channelInvitePreview: (code: string) => Effect.Effect<PageMeta | null, Offline>
  /** Whose personal invite link a code is, before sign-in: their name, and their photo when everyone may see it. */
  readonly personInvitePreview: (code: string) => Effect.Effect<PageMeta | null, Offline>
  /**
   * An invite link's page before sign-in (`GET /api/invite`): the Group and who invited, or why the link is dead. null
   * from a server older than it: `invitePreview` still answers there.
   */
  readonly inviteCard: (code: string) => Effect.Effect<InviteCard | null, Offline>
  readonly signOut: Effect.Effect<void>
  /**
   * Deletes the account for good (`POST /api/account/delete`) and forgets the session. `email` left out: the account that
   * is signed in; with it, no session is needed.
   */
  readonly deleteAccount: (input: {
    readonly password: string
    readonly email?: string
  }) => Effect.Effect<void, AuthFailed>
  readonly call: Call
  /**
   * Uploads one file (`POST /api/media`; in fake mode, into memory) and answers its `Media`, which a message then
   * sends as `{ _tag: "media", items: [{ _tag: "upload", mediaId: media.id }] }`. Works with a browser File or Blob and
   * with React Native's. Fails with Invalid (too big, wrong type), RateLimited (30 a minute), Unauthenticated or Offline.
   */
  readonly upload: (file: Blob, meta: MediaUpload, onProgress?: UploadProgress) => Effect.Effect<Media, ClientFailure>
  /**
   * A URL for an <img>, <video>, <audio> or expo-image source: `${server}/api/media/${id}?ticket=…` (real) or a blob:/data:
   * URL (fake). The ticket is cached and renewed a minute before it expires; call this again to render later (cheap after
   * the first call). Resolve it once per mounted viewer rather than per frame.
   */
  readonly mediaUrl: (id: MediaId) => Effect.Effect<string, ClientFailure>
  /** Never fails: it reconnects with backoff and says so with Connected/Disconnected, and ends with Ended when the session is gone. */
  readonly live: Stream.Stream<LiveSignal>
  /**
   * Bot summaries as they change (`summaries.subscribe`). It never fails and has retries of its own: whatever happens
   * to it, `live` and its socket don't notice. Empty while `info` hasn't said that the server has summaries on.
   */
  readonly summaries: Stream.Stream<SummarySignal>
}

const missing = Effect.die("NawahClient is not provided")

/**
 * The one way the web app talks to a Nawah server: the real one over HTTP and
 * WebSocket RPC (`real.ts`), or the in-browser fake (`../fake/backend.ts`).
 * A Reference, so `Command.make` bodies can read it; `main.ts` provides it.
 */
export const NawahClient = Context.Reference<NawahClientShape>("@nawah/client/NawahClient", {
  defaultValue: () => ({
    mode: "fake",
    serverUrl: "",
    info: missing,
    policy: () => missing,
    restore: missing,
    signIn: () => missing,
    signUp: () => missing,
    emailCode: () => missing,
    resetPassword: () => missing,
    appealBan: () => missing,
    invitePreview: () => missing,
    personInvitePreview: () => missing,
    channelInvitePreview: () => missing,
    inviteCard: () => missing,
    signOut: missing,
    deleteAccount: () => missing,
    call: () => missing,
    upload: () => missing,
    mediaUrl: () => missing,
    live: Stream.die("NawahClient is not provided"),
    summaries: Stream.die("NawahClient is not provided"),
  }),
})

/** Words for a failed call, for a toast. */
export const describeFailure = (e: ClientFailure | AuthFailed): string => {
  switch (e._tag) {
    case "Unauthenticated":
      return tClient("fail.session")
    case "Forbidden":
    case "Invalid":
    case "Conflict":
      return failureWords(e)
    case "AgainstRules":
      return failureWords(known("against-rules"))
    case "Offline":
    case "ServerOutdated":
    case "AuthFailed":
      return e.message
    case "NotFound":
      return tClient("fail.notFound", { what: thingWords(e.what) })
    case "RateLimited":
      return e.retryAfterMs < 60_000
        ? tClient("fail.rateLimited")
        : tClient("fail.rateLimitedIn", { n: String(Math.ceil(e.retryAfterMs / 60_000)) })
  }
}
