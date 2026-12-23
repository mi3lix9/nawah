import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import {
  encrypt,
  fromBase64Url,
  importVapidKey,
  MAX_PLAINTEXT,
  newVapidKeys,
  signJwt,
  toBase64Url,
  validKeys,
} from "./crypto.ts"
import { newBrowser, readVapidJwt } from "./fixtures.ts"

// RFC 8291 §5 and appendix A.
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  keys: {
    p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    auth: "BTBZMqHH6r4Tts7J_aSIgg",
  },
  fixed: {
    salt: "DGv6ra1nlYgDCS1FRnbzlw",
    publicKey: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    privateKey: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  },
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
}
const bytes = (s: string) => new TextEncoder().encode(s)

it.effect("encrypts the example of RFC 8291 to the same bytes", () =>
  Effect.gen(function* () {
    const body = yield* Effect.promise(() => encrypt(bytes(RFC.plaintext), RFC.keys, RFC.fixed))
    expect(toBase64Url(body)).toBe(RFC.body)
  }),
)

it.effect("a browser reads what it is sent, up to the longest that fits; every send differs", () =>
  Effect.gen(function* () {
    const browser = yield* Effect.promise(() => newBrowser("https://push.example.com/a"))
    const text = "ا".repeat(Math.floor(MAX_PLAINTEXT / 2))
    const first = yield* Effect.promise(() => encrypt(bytes(text), browser.device.keys))
    const second = yield* Effect.promise(() => encrypt(bytes(text), browser.device.keys))
    expect(yield* Effect.promise(() => browser.read(first))).toBe(text)
    expect(toBase64Url(first)).not.toBe(toBase64Url(second))
    expect(first.length).toBeLessThanOrEqual(4096)
    const tooLong = yield* Effect.promise(() =>
      encrypt(new Uint8Array(MAX_PLAINTEXT + 1), browser.device.keys).then(
        () => "sent",
        () => "refused",
      ),
    )
    expect(tooLong).toBe("refused")
  }),
)

it.effect("takes only a real key and a 16-byte secret", () =>
  Effect.gen(function* () {
    const ok = (p256dh: string, auth: string) => Effect.promise(() => validKeys({ p256dh, auth }))
    expect(yield* ok(RFC.keys.p256dh, RFC.keys.auth)).toBe(true)
    expect(yield* ok(RFC.keys.p256dh, "AAAA")).toBe(false)
    expect(yield* ok("", RFC.keys.auth)).toBe(false)
    // The right length, but no point of the curve.
    expect(yield* ok(toBase64Url(new Uint8Array(65).fill(4)), RFC.keys.auth)).toBe(false)
  }),
)

it.effect("signs with a VAPID pair, and refuses two keys that aren't one", () =>
  Effect.gen(function* () {
    const [a, b] = yield* Effect.promise(() => Promise.all([newVapidKeys(), newVapidKeys()]))
    expect(fromBase64Url(a.publicKey).length).toBe(65)
    const jwt = yield* Effect.promise(async () =>
      signJwt(await importVapidKey(a.publicKey, a.privateKey), { aud: "x" }),
    )
    expect(yield* Effect.promise(() => readVapidJwt(jwt, a.publicKey))).toEqual({ aud: "x" })
    expect(yield* Effect.promise(() => readVapidJwt(jwt, b.publicKey))).toBeNull()
    const mixed = yield* Effect.promise(() =>
      importVapidKey(a.publicKey, b.privateKey).then(
        () => "taken",
        () => "refused",
      ),
    )
    expect(mixed).toBe("refused")
  }),
)
