import { type PushNotice, PushNotice as PushNoticeSchema } from "@nawah/contracts"
import { Context, Effect, Layer, Schema, Semaphore } from "effect"
import { Remote } from "../media/Remote.ts"
import { now, sha256 } from "../util.ts"
import { encrypt, signJwt } from "./crypto.ts"
import { postPublic } from "./endpoint.ts"
import { whyLine } from "./notice.ts"
import { PushHttp, type PushHttpError, type PushResponse } from "./PushHttp.ts"
import { type PushKeys, PushKeysRef } from "./settings.ts"

/** How long a push service keeps a notification for a device that is off. */
const TTL_SECONDS = 86_400
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"

export interface DeviceAddress {
  readonly id: string
  readonly kind: string
  readonly address: string
  readonly p256dh: string | null
  readonly auth: string | null
}

export type Outcome =
  | { readonly _tag: "sent" }
  /** The push service doesn't know this device any more. */
  | { readonly _tag: "gone" }
  | { readonly _tag: "retry"; readonly reason: string; readonly afterMs: number }
  /** It will never take this one. */
  | { readonly _tag: "refused"; readonly reason: string }

/** `retry-after`: seconds or a date; 0 when missing or unreadable. */
export const retryAfterMs = (header: string | null, t: number): number => {
  if (header === null) return 0
  if (/^\d+$/.test(header.trim())) return Number(header) * 1000
  const at = Date.parse(header)
  return Number.isNaN(at) ? 0 : Math.max(0, at - t)
}

const busy = (res: PushResponse, t: number): Outcome => ({
  _tag: "retry",
  reason: `it answered ${res.status}`,
  afterMs: retryAfterMs(res.retryAfter, t),
})
const isBusy = (status: number) => status === 408 || status === 429 || status >= 500

const FcmError = Schema.fromJsonString(
  Schema.Struct({
    error: Schema.Struct({
      details: Schema.optionalKey(Schema.Array(Schema.Struct({ errorCode: Schema.optionalKey(Schema.String) }))),
    }),
  }),
)
const GoogleToken = Schema.fromJsonString(Schema.Struct({ access_token: Schema.String, expires_in: Schema.Number }))
const encodeNotice = Schema.encodeEffect(Schema.fromJsonString(PushNoticeSchema))

/** Hands one notification to a device's push service. Never fails: the outcome says what to do with it. */
export class PushSender extends Context.Service<
  PushSender,
  { send(device: DeviceAddress, notice: PushNotice): Effect.Effect<Outcome> }
>()("@nawah/server/push/PushSender") {
  static readonly layer = Layer.effect(
    PushSender,
    Effect.gen(function* () {
      const keys = yield* PushKeysRef
      const http = yield* PushHttp
      const remote = yield* Remote
      const post = (url: string, request: Parameters<typeof postPublic>[1]) =>
        postPublic(url, request).pipe(Effect.provideService(PushHttp, http), Effect.provideService(Remote, remote))

      const sendWeb = Effect.fnUntraced(function* (
        web: NonNullable<PushKeys["web"]>,
        device: DeviceAddress,
        notice: PushNotice,
      ) {
        const t = yield* now
        const json = yield* encodeNotice(notice).pipe(Effect.orDie)
        const body = yield* Effect.promise(() =>
          encrypt(new TextEncoder().encode(json), { p256dh: device.p256dh ?? "", auth: device.auth ?? "" }),
        )
        const jwt = yield* Effect.promise(() =>
          signJwt(web.key, {
            aud: new URL(device.address).origin,
            exp: Math.floor(t / 1000) + 12 * 3600,
            sub: web.subject,
          }),
        )
        const res = yield* post(device.address, {
          headers: {
            authorization: `vapid t=${jwt}, k=${web.publicKey}`,
            "content-encoding": "aes128gcm",
            "content-type": "application/octet-stream",
            ttl: String(TTL_SECONDS),
            urgency: "high",
            // The service keeps only the newest of a topic. A hash: it can't tell the chat, or that two people share one.
            topic: sha256(`${device.id}:${notice.tag}`).slice(0, 32),
          },
          body,
        })
        if (res.status >= 200 && res.status < 300) return { _tag: "sent" } satisfies Outcome
        if (res.status === 404 || res.status === 410) return { _tag: "gone" } satisfies Outcome
        if (isBusy(res.status)) return busy(res, t)
        return { _tag: "refused", reason: `it answered ${res.status}` } satisfies Outcome
      })

      let access: { readonly token: string; readonly until: number } | null = null
      const lock = Semaphore.makeUnsafe(1)
      /** Google's access token, kept until a minute before it ends; an `Outcome` when there is none to be had. */
      const accessToken = Effect.fnUntraced(function* (fcm: NonNullable<PushKeys["fcm"]>) {
        const t = yield* now
        if (access !== null && access.until > t) return access.token
        const iat = Math.floor(t / 1000)
        const assertion = yield* Effect.promise(() =>
          signJwt(fcm.key, { iss: fcm.clientEmail, scope: FCM_SCOPE, aud: GOOGLE_TOKEN_URL, iat, exp: iat + 3600 }),
        )
        const res = yield* post(GOOGLE_TOKEN_URL, {
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion,
          }).toString(),
        })
        if (isBusy(res.status)) return busy(res, t)
        const found = yield* Schema.decodeUnknownEffect(GoogleToken)(res.body).pipe(Effect.option)
        if (res.status !== 200 || found._tag === "None")
          return {
            _tag: "refused",
            reason: `Google refused the service account (${res.status})`,
          } satisfies Outcome
        access = { token: found.value.access_token, until: t + (found.value.expires_in - 60) * 1000 }
        return access.token
      }, lock.withPermits(1))

      const sendAndroid = Effect.fnUntraced(function* (
        fcm: NonNullable<PushKeys["fcm"]>,
        device: DeviceAddress,
        notice: PushNotice,
      ) {
        const token = yield* accessToken(fcm)
        if (typeof token !== "string") return token
        const t = yield* now
        const why = whyLine(notice)
        const res = yield* post(
          `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcm.projectId)}/messages:send`,
          {
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body: JSON.stringify({
              message: {
                token: device.address,
                notification: { title: notice.title, body: why === null ? notice.body : `${notice.body}\n${why}` },
                data: { notice: yield* encodeNotice(notice).pipe(Effect.orDie) },
                android: {
                  priority: "HIGH",
                  ttl: `${TTL_SECONDS}s`,
                  // No `collapse_key`: Google keeps only four of them for a phone that is off. The tag replaces on the phone.
                  notification: { tag: notice.tag, visibility: "PRIVATE" },
                },
              },
            }),
          },
        )
        if (res.status === 200) return { _tag: "sent" } satisfies Outcome
        const error = yield* Schema.decodeUnknownEffect(FcmError)(res.body).pipe(Effect.option)
        const code =
          error._tag === "Some"
            ? error.value.error.details?.find((d) => d.errorCode !== undefined)?.errorCode
            : undefined
        if (code === "UNREGISTERED" || code === "SENDER_ID_MISMATCH") return { _tag: "gone" } satisfies Outcome
        if (isBusy(res.status)) return busy(res, t)
        if (res.status === 401) {
          access = null
          return busy(res, t)
        }
        return { _tag: "refused", reason: `it answered ${res.status}${code ? ` ${code}` : ""}` } satisfies Outcome
      })

      const unreachable = (e: PushHttpError): Effect.Effect<Outcome> =>
        Effect.succeed(
          e.retry ? { _tag: "retry", reason: e.reason, afterMs: 0 } : { _tag: "refused", reason: e.reason },
        )

      return PushSender.of({
        send: Effect.fn("PushSender.send")(function* (device: DeviceAddress, notice: PushNotice) {
          const sending: Effect.Effect<Outcome, PushHttpError> =
            device.kind === "web" && keys.web !== null
              ? sendWeb(keys.web, device, notice)
              : device.kind === "android" && keys.fcm !== null
                ? sendAndroid(keys.fcm, device, notice)
                : Effect.succeed({ _tag: "refused", reason: "this server has no keys for it" })
          return yield* sending.pipe(Effect.catch(unreachable))
        }),
      })
    }),
  )
}
