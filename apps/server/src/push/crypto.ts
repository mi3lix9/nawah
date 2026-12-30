// Web push encryption (RFC 8291, one `aes128gcm` record of RFC 8188) and signed JWTs, on Web Crypto.

type Bytes = Uint8Array<ArrayBuffer>

const text = new TextEncoder()
export const fromBase64Url = (s: string): Bytes => new Uint8Array(Buffer.from(s, "base64url"))
export const toBase64Url = (b: Uint8Array): string => Buffer.from(b).toString("base64url")

const concat = (...parts: ReadonlyArray<Uint8Array>): Bytes => new Uint8Array(Buffer.concat(parts))

const P256 = { name: "ECDH", namedCurve: "P-256" } as const

/** A P-256 private key: `d` and its uncompressed public point, both base64url, as Web Crypto takes them. */
export const ecJwk = (publicKey: string, privateKey: string) => {
  const point = fromBase64Url(publicKey)
  return {
    kty: "EC",
    crv: "P-256",
    d: privateKey,
    x: toBase64Url(point.subarray(1, 33)),
    y: toBase64Url(point.subarray(33, 65)),
  }
}

const hkdf = async (salt: Bytes, secret: Bytes, info: Uint8Array, bytes: number): Promise<Bytes> => {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"])
  const params = { name: "HKDF", hash: "SHA-256", salt, info: concat(info) }
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, bytes * 8))
}

const RECORD_SIZE = 4096
/** One record: the size less the header (86), the tag (16) and the delimiter (1). */
export const MAX_PLAINTEXT = RECORD_SIZE - 86 - 16 - 1

export interface SubscriptionKeys {
  /** The browser's public key, base64url of the uncompressed point. */
  readonly p256dh: string
  readonly auth: string
}

/** Are these a real P-256 point and a 16-byte secret? */
export const validKeys = async (keys: SubscriptionKeys): Promise<boolean> => {
  const point = fromBase64Url(keys.p256dh)
  if (point.length !== 65 || point[0] !== 4 || fromBase64Url(keys.auth).length !== 16) return false
  return crypto.subtle.importKey("raw", point, P256, false, []).then(
    () => true,
    () => false,
  )
}

/** `fixed` stands in for the random salt and one-use key pair: only the RFC's example needs it. */
export const encrypt = async (
  plaintext: Uint8Array,
  keys: SubscriptionKeys,
  fixed?: { readonly salt: string; readonly publicKey: string; readonly privateKey: string },
): Promise<Bytes> => {
  if (plaintext.length > MAX_PLAINTEXT) throw new Error("the notification is too long")
  const theirs = fromBase64Url(keys.p256dh)
  const salt = fixed ? fromBase64Url(fixed.salt) : crypto.getRandomValues(new Uint8Array(16))
  const pair = fixed ? null : await crypto.subtle.generateKey(P256, true, ["deriveBits"])
  const ours = fixed
    ? fromBase64Url(fixed.publicKey)
    : new Uint8Array(await crypto.subtle.exportKey("raw", pair!.publicKey))
  const privateKey = fixed
    ? await crypto.subtle.importKey("jwk", ecJwk(fixed.publicKey, fixed.privateKey), P256, false, ["deriveBits"])
    : pair!.privateKey
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, P256, false, []) },
      privateKey,
      256,
    ),
  )
  const secret = await hkdf(fromBase64Url(keys.auth), shared, concat(text.encode("WebPush: info\0"), theirs, ours), 32)
  const contentKey = await hkdf(salt, secret, text.encode("Content-Encoding: aes128gcm\0"), 16)
  const nonce = await hkdf(salt, secret, text.encode("Content-Encoding: nonce\0"), 12)
  const aes = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"])
  // 2: the delimiter of the last (here the only) record.
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    aes,
    concat(plaintext, new Uint8Array([2])),
  )
  const header = new Uint8Array(21)
  header.set(salt)
  new DataView(header.buffer).setUint32(16, RECORD_SIZE)
  header[20] = ours.length
  return concat(header, ours, new Uint8Array(sealed))
}

/** `alg` ES256 (VAPID, Apple) or RS256 (Google), from the key it was imported with. `keyId`: Apple asks which key. */
export const signJwt = async (key: CryptoKey, claims: Record<string, unknown>, keyId?: string): Promise<string> => {
  const ec = key.algorithm.name === "ECDSA"
  const part = (v: unknown) => toBase64Url(text.encode(JSON.stringify(v)))
  const signed = `${part({ typ: "JWT", alg: ec ? "ES256" : "RS256", ...(keyId ? { kid: keyId } : {}) })}.${part(claims)}`
  const algorithm = ec ? { name: "ECDSA", hash: "SHA-256" } : { name: "RSASSA-PKCS1-v1_5" }
  return `${signed}.${toBase64Url(new Uint8Array(await crypto.subtle.sign(algorithm, key, text.encode(signed))))}`
}

/** The VAPID signing key; rejects when the two keys aren't a pair. */
export const importVapidKey = async (publicKey: string, privateKey: string): Promise<CryptoKey> => {
  const point = fromBase64Url(publicKey)
  if (point.length !== 65 || point[0] !== 4 || fromBase64Url(privateKey).length !== 32) throw new Error("wrong length")
  const curve = { name: "ECDSA", namedCurve: "P-256" }
  const hash = { name: "ECDSA", hash: "SHA-256" }
  const key = await crypto.subtle.importKey("jwk", ecJwk(publicKey, privateKey), curve, false, ["sign"])
  const check = await crypto.subtle.importKey("raw", point, curve, false, ["verify"])
  const probe = text.encode("nawah")
  if (!(await crypto.subtle.verify(hash, check, await crypto.subtle.sign(hash, key, probe), probe)))
    throw new Error("not a pair")
  return key
}

const pemBytes = (pem: string): Bytes =>
  new Uint8Array(Buffer.from(pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s/g, ""), "base64"))

/** The private key of a Google service account (PKCS #8 PEM). */
export const importServiceAccountKey = (pem: string): Promise<CryptoKey> =>
  crypto.subtle.importKey("pkcs8", pemBytes(pem), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"])

/** Apple's `.p8` key (PKCS #8 PEM, P-256). */
export const importAppleKey = (pem: string): Promise<CryptoKey> =>
  crypto.subtle.importKey("pkcs8", pemBytes(pem), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])

/** A new VAPID pair, base64url, for `vapidKeys.ts` and tests. */
export const newVapidKeys = async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  return {
    publicKey: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
    privateKey: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d!,
  }
}
