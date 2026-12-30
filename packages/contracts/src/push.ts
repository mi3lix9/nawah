import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./errors.ts"
import { ApprovalId, ConversationId, MessageId, Millis } from "./ids.ts"
import { NotifyReason } from "./summaries.ts"

// Push notifications (specs/bot-summaries/PUSH.md). An RPC group of its own on the same socket, like SummaryRpcs. A
// server from before it doesn't know these calls: clients then show no notification settings.

/** `pd_…`: one app or browser that gets my notifications. */
export const PushDeviceId = Schema.String.pipe(Schema.brand("PushDeviceId"))
export type PushDeviceId = typeof PushDeviceId.Type

export const PushDeviceKind = Schema.Literals(["web", "android", "ios"])
export type PushDeviceKind = typeof PushDeviceKind.Type

export const PushPhone = Schema.Literals(["android", "ios"])
export type PushPhone = typeof PushPhone.Type

/** What the server's own words on a phone are in ("New message"). */
export const PushLanguage = Schema.Literals(["en", "ar"])
export type PushLanguage = typeof PushLanguage.Type

/** What this server can send. All off: its owner set no keys. */
export const PushServer = Schema.Struct({
  /** The VAPID public key (`applicationServerKey`, base64url) for `pushManager.subscribe`; null: web push is off. */
  webKey: Schema.NullOr(Schema.String),
  android: Schema.Boolean,
  ios: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /** It reaches the phones it has no key for through this relay (an https origin); null: it doesn't. */
  relay: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type PushServer = typeof PushServer.Type

/** `pr_…`: what a relay calls one phone. Whoever has it can make that phone say "New message", and nothing else. */
export const RelayAddress = Schema.String.check(Schema.isPattern(/^pr_[A-Za-z0-9_-]{43}$/))
export type RelayAddress = typeof RelayAddress.Type

/** Apple's device token, in hex. */
const AppleToken = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64,200}$/i))
const FirebaseToken = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2048))

/**
 * `web`: `PushSubscription.toJSON()`. `android`: the Firebase registration token. `ios`: Apple's device token. `relay`:
 * the address the app got from its relay, instead of its token.
 */
export const NewPushDevice = Schema.Union([
  Schema.TaggedStruct("web", {
    endpoint: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2048)),
    keys: Schema.Struct({
      p256dh: Schema.String.check(Schema.isMaxLength(200)),
      auth: Schema.String.check(Schema.isMaxLength(100)),
    }),
  }),
  Schema.TaggedStruct("android", { token: FirebaseToken }),
  Schema.TaggedStruct("ios", { token: AppleToken }),
  Schema.TaggedStruct("relay", { address: RelayAddress, phone: PushPhone }),
])
export type NewPushDevice = typeof NewPushDevice.Type

export const PushDevice = Schema.Struct({
  id: PushDeviceId,
  kind: PushDeviceKind,
  /** The session's label ("Chrome on macOS"); null when unknown. */
  name: Schema.NullOr(Schema.String),
  /** It belongs to the session that asks. */
  current: Schema.Boolean,
  createdAt: Millis,
})
export type PushDevice = typeof PushDevice.Type

/** Mine, for all my devices. */
export const PushSettings = Schema.Struct({
  enabled: Schema.Boolean,
  /** Notifications say only that something came: no names, no text. */
  hideText: Schema.Boolean,
})
export type PushSettings = typeof PushSettings.Type

export const DEFAULT_PUSH_SETTINGS: PushSettings = { enabled: true, hideText: false }

/** Why it came. `about-me` and `words` come from a Bot's reading of a muted chat. */
export const PushReason = Schema.Union([NotifyReason, Schema.Literal("approval")])
export type PushReason = typeof PushReason.Type

/**
 * What a device gets, as JSON: the body of a web push, and `notice` in a phone's message. `title` and `body` can
 * be shown as they are (in English where the server wrote them); `reason`, `muted` and `hidden` let the app say it in
 * the person's language.
 */
export const PushNotice = Schema.Struct({
  v: Schema.Literal(1),
  /** A newer notification with the same tag replaces the older one: one per chat. */
  tag: Schema.String,
  title: Schema.String,
  body: Schema.String,
  /** The person hides the text: `title` and `body` name nobody. */
  hidden: Schema.Boolean,
  reason: PushReason,
  /** The chat is muted and this got through: offer "Not useful". */
  muted: Schema.Boolean,
  /** Unread messages there, at least 1, at most 99. */
  unread: Schema.Number,
  conversationId: Schema.NullOr(ConversationId),
  threadRootId: Schema.NullOr(MessageId),
  messageId: Schema.NullOr(MessageId),
  approvalId: Schema.NullOr(ApprovalId),
})
export type PushNotice = typeof PushNotice.Type

// The relay (PUSH.md, Relay): plain HTTP on the server of whoever published the app. No sign-in.

/** `POST /api/push-relay/register`, from the app. `address`: the one it has; it stays while the token is the same. */
const relayRegister = { language: PushLanguage, address: Schema.optionalKey(RelayAddress) }
export const RelayRegister = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("android"), token: FirebaseToken, ...relayRegister }),
  // The token becomes a part of the path at Apple.
  Schema.Struct({ kind: Schema.Literal("ios"), token: AppleToken, ...relayRegister }),
])
export type RelayRegister = typeof RelayRegister.Type

/** What `register` answers, and all that a server sends to `/send`: there is no field for anything else. */
export const RelayPhone = Schema.Struct({ address: RelayAddress })
export type RelayPhone = typeof RelayPhone.Type

export const RELAY_PATH = "/api/push-relay"

const rpc = <const Tag extends string, const P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: ApiError })

export const PushRpcs = RpcGroup.make(
  rpc("push.server", {}, PushServer),
  /**
   * This app gets my notifications, until its session ends. Call it at every start: it is the same device while the
   * address is the same, and a new address replaces the session's old one.
   */
  rpc("push.register", { device: NewPushDevice, language: Schema.optionalKey(PushLanguage) }, PushDevice),
  /** One of mine; NotFound for another person's. */
  rpc("push.remove", { id: PushDeviceId }, Schema.Void),
  /** iPhones are left out unless `ios` asks for them: an app from before them can't read that kind. */
  rpc("push.devices", { ios: Schema.optionalKey(Schema.Boolean) }, Schema.Array(PushDevice)),
  rpc("push.settings", {}, PushSettings),
  /** Left-out keys stay. */
  rpc(
    "push.setSettings",
    {
      patch: Schema.Struct({
        enabled: Schema.optionalKey(Schema.Boolean),
        hideText: Schema.optionalKey(Schema.Boolean),
      }),
    },
    PushSettings,
  ),
)
