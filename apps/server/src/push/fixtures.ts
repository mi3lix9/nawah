import { type Person, type PersonId, PushNotice, type SessionId } from "@nawah/contracts"
import { Effect, Layer, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { makeTestApp, person } from "../../test/support.ts"
import type { OwnerSettings } from "../config/ownerSettings.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { Remote, RemoteError } from "../media/Remote.ts"
import {
  fromBase64Url,
  importAppleKey,
  importServiceAccountKey,
  importVapidKey,
  newVapidKeys,
  toBase64Url,
} from "./crypto.ts"
import { PushDevices } from "./PushDevices.ts"
import { PushHttp, PushHttpError, type PushResponse } from "./PushHttp.ts"
import { deliver, fanOut } from "./PushWorker.ts"
import type { PushKeys } from "./settings.ts"

// Test stand-ins for the push services. Keys are made for each run; nothing here reaches the network.

/** A service account's private key as its key file has it. */
export const newServiceAccountPem = async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )
  const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64")
  return `-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----\n`
}

/** Apple's `.p8` file. */
export const newAppleKeyPem = async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64")
  return `-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----`
}

export const RELAY = "https://relay.example.com"

export const testKeys = async (): Promise<PushKeys> => {
  const vapid = await newVapidKeys()
  return {
    web: {
      publicKey: vapid.publicKey,
      key: await importVapidKey(vapid.publicKey, vapid.privateKey),
      subject: "mailto:owner@test.dev",
    },
    fcm: {
      projectId: "test-project",
      clientEmail: "push@test-project.iam.gserviceaccount.com",
      key: await importServiceAccountKey(await newServiceAccountPem()),
    },
    apns: {
      key: await importAppleKey(await newAppleKeyPem()),
      keyId: "KEY1234567",
      teamId: "TEAM123456",
      topic: "app.nawah.one",
      origin: "https://api.push.apple.com",
    },
    relay: RELAY,
    runRelay: true,
    worker: false,
  }
}

export interface Call {
  readonly url: string
  readonly ip: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: Uint8Array | string
}

const FcmBody = Schema.fromJsonString(
  Schema.Struct({
    message: Schema.Struct({
      token: Schema.String,
      data: Schema.Struct({
        title: Schema.String,
        body: Schema.String,
        channelId: Schema.Literal("messages"),
        tag: Schema.String,
        // Only a relayed one has neither.
        to: Schema.optionalKey(Schema.String),
        notice: Schema.optionalKey(Schema.fromJsonString(PushNotice)),
      }),
    }),
  }),
)

const AppleBody = Schema.fromJsonString(
  Schema.Struct({
    aps: Schema.Struct({
      alert: Schema.Struct({ title: Schema.String, body: Schema.String }),
      sound: Schema.String,
      "thread-id": Schema.String,
    }),
    notice: Schema.optionalKey(Schema.fromJsonString(PushNotice)),
  }),
)
const RelayBody = Schema.fromJsonString(Schema.Struct({ address: Schema.String }))

/** The test app with push on. `answers` maps a phone's token, a relay or a web address to what the service says next. */
export const pushApp = async (owner?: OwnerSettings) => {
  const keys = await testKeys()
  const state = {
    calls: [] as Array<Call>,
    answers: new Map<string, Partial<PushResponse> | "unreachable">(),
    /** What every host name resolves to. */
    ips: ["93.184.216.34"] as ReadonlyArray<string>,
    /** Runs in the middle of a send to a phone. */
    onSend: null as Effect.Effect<void> | null,
  }
  const sentTo = (token: string) =>
    state.calls.flatMap((c) => {
      if (typeof c.body !== "string" || !c.url.endsWith("/messages:send")) return []
      const { message } = Schema.decodeUnknownSync(FcmBody)(c.body)
      const { title, body, notice } = message.data
      return message.token === token && notice ? [{ ...notice, shown: { title, body } }] : []
    })
  /** What Apple was sent for one iPhone. */
  const toApple = (token: string) =>
    state.calls.flatMap((c) =>
      typeof c.body === "string" && c.url.endsWith(`/3/device/${token}`)
        ? [{ headers: c.headers, ...Schema.decodeUnknownSync(AppleBody)(c.body) }]
        : [],
    )
  const answerTo = (to: string) => {
    const answer = state.answers.get(to)
    return answer === "unreachable"
      ? Effect.fail(new PushHttpError({ reason: "could not connect", retry: true }))
      : Effect.succeed({ status: 200, retryAfter: null, body: "{}", ...answer })
  }
  const http = Layer.succeed(
    PushHttp,
    PushHttp.of({
      postApple: ({ origin, path, headers, body }) =>
        Effect.suspend(() => {
          state.calls.push({ url: `${origin}${path}`, ip: "", headers, body })
          return answerTo(path.slice(path.lastIndexOf("/") + 1))
        }),
      post: ({ url, ip, headers, body }) =>
        Effect.suspend(() => {
          state.calls.push({ url: url.href, ip, headers, body })
          if (url.host === "oauth2.googleapis.com")
            return Effect.succeed({
              status: 200,
              retryAfter: null,
              body: JSON.stringify({ access_token: "google-token", expires_in: 3600 }),
            })
          const reply = answerTo(
            typeof body !== "string"
              ? url.href
              : url.origin === RELAY
                ? Schema.decodeUnknownSync(RelayBody)(body).address
                : Schema.decodeUnknownSync(FcmBody)(body).message.token,
          )
          return state.onSend === null ? reply : state.onSend.pipe(Effect.andThen(reply))
        }),
    }),
  )
  const remote = Layer.succeed(
    Remote,
    Remote.of({
      resolve: () => Effect.sync(() => state.ips),
      get: () => Effect.fail(new RemoteError({ reason: "offline" })),
    }),
  )
  return {
    keys,
    state,
    sentTo,
    toApple,
    layer: makeTestApp(PhotoStore.layerMemory, { push: keys, pushHttp: http, remote, ...(owner ? { owner } : {}) }),
  }
}

/** The person's newest session. */
export const sessionOf = (who: PersonId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{
      id: SessionId
    }>`SELECT id FROM sessions WHERE person_id = ${who} ORDER BY created_at DESC, id DESC LIMIT 1`.pipe(
      Effect.map((r) => r[0]!.id),
    ),
  )

let phones = 0
/** Gives someone an Android phone on their session; answers its token. */
export const addPhone = (who: Person) =>
  Effect.gen(function* () {
    const token = `phone-${phones++}-${Math.random().toString(36).slice(2)}`
    yield* (yield* PushDevices).register(who.id, yield* sessionOf(who.id), { _tag: "android", token })
    return token
  })

/** Someone with a phone. */
export const withPhone = (name: string) =>
  Effect.gen(function* () {
    const who = yield* person(name)
    return { ...who, phone: yield* addPhone(who) }
  })

/** The worker's round, the wait before sending, and the round that sends. */
export const pushNow = Effect.gen(function* () {
  yield* fanOut()
  yield* TestClock.adjust("5 seconds")
  yield* deliver()
})

/** A browser's subscription, with what it takes to read what it is sent (the receiving side of RFC 8291). */
export const newBrowser = async (endpoint: string) => {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])
  const mine = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))
  const auth = crypto.getRandomValues(new Uint8Array(16))
  const hkdf = async (salt: Uint8Array, secret: Uint8Array, info: Uint8Array, bytes: number) => {
    const key = await crypto.subtle.importKey("raw", new Uint8Array(secret), "HKDF", false, ["deriveBits"])
    const params = { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(salt), info: new Uint8Array(info) }
    return new Uint8Array(await crypto.subtle.deriveBits(params, key, bytes * 8))
  }
  const text = (s: string) => new TextEncoder().encode(s)
  return {
    device: { _tag: "web" as const, endpoint, keys: { p256dh: toBase64Url(mine), auth: toBase64Url(auth) } },
    read: async (body: Uint8Array): Promise<string> => {
      const salt = body.slice(0, 16)
      const theirs = body.slice(21, 21 + body[20]!)
      const sender = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, [])
      const shared = new Uint8Array(
        await crypto.subtle.deriveBits({ name: "ECDH", public: sender }, pair.privateKey, 256),
      )
      const info = Buffer.concat([text("WebPush: info\0"), mine, theirs])
      const secret = await hkdf(auth, shared, info, 32)
      const contentKey = await hkdf(salt, secret, text("Content-Encoding: aes128gcm\0"), 16)
      const iv = await hkdf(salt, secret, text("Content-Encoding: nonce\0"), 12)
      const key = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["decrypt"])
      const plain = new Uint8Array(
        await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, body.slice(21 + theirs.length)),
      )
      // The last byte is the record's delimiter.
      return new TextDecoder().decode(plain.slice(0, -1))
    },
  }
}

/** The claims of a JWT, when `publicKey` (VAPID) signed it. */
export const readVapidJwt = async (jwt: string, publicKey: string): Promise<Record<string, unknown> | null> => {
  const [head, claims, signature] = jwt.split(".") as [string, string, string]
  const curve = { name: "ECDSA", namedCurve: "P-256" }
  const key = await crypto.subtle.importKey("raw", fromBase64Url(publicKey), curve, false, ["verify"])
  const signed = new TextEncoder().encode(`${head}.${claims}`)
  const good = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, fromBase64Url(signature), signed)
  return good ? (JSON.parse(Buffer.from(claims, "base64url").toString("utf8")) as Record<string, unknown>) : null
}
