import { Invalid } from "@nawah/contracts"
import { Effect } from "effect"
import { isIP } from "node:net"
import { photoType } from "../groups/PhotoStore.ts"
import { isBlockedAddress } from "./address.ts"
import { Remote } from "./Remote.ts"

export const MAX_REMOTE_BYTES = 10 * 1024 * 1024
const MAX_REDIRECTS = 3

export type ImageType = "image/jpeg" | "image/png" | "image/webp" | "image/gif"

/** The image type the first bytes announce (jpeg, png, webp, gif), or null. */
export const sniffImage = (b: Uint8Array): ImageType | null =>
  photoType(b) ?? (new TextDecoder("latin1").decode(b.subarray(0, 6)).match(/^GIF8[79]a$/) ? "image/gif" : null)

/**
 * One https GET through the proxy's rules: every hop's addresses are all checked (no private, loopback, link-local,
 * CGNAT or metadata address), and the request goes to the address that was checked. At most 3 redirects, 10 s in all,
 * `maxBytes`. Invalid naming the URL otherwise. Answers the bytes, the last hop's URL and its Content-Type.
 */
export const fetchRemote = (
  url: string,
  options: { readonly accept: string; readonly maxBytes: number; readonly truncate?: boolean },
) => {
  const fail = (reason: string) => new Invalid({ message: `Couldn't fetch ${url}: ${reason}` })
  return Effect.gen(function* () {
    const remote = yield* Remote
    let current = yield* Effect.try({ try: () => new URL(url), catch: () => fail("that is not a URL") })
    for (let hop = 0; ; hop++) {
      if (current.protocol !== "https:") return yield* fail("only https is allowed")
      if (current.username || current.password) return yield* fail("a URL with a password is not allowed")
      const host = current.hostname.replace(/^\[|\]$/g, "")
      const ips = isIP(host) ? [host] : yield* remote.resolve(host).pipe(Effect.mapError((e) => fail(e.reason)))
      if (ips.length === 0 || ips.some(isBlockedAddress)) return yield* fail("that address is not allowed")
      const res = yield* remote
        .get({ url: current, ip: ips[0]!, ...options })
        .pipe(Effect.mapError((e) => fail(e.reason)))
      if (res.status >= 300 && res.status < 400) {
        if (!res.location) return yield* fail("it redirects nowhere")
        if (hop >= MAX_REDIRECTS) return yield* fail("too many redirects")
        current = yield* Effect.try({ try: () => new URL(res.location!, current), catch: () => fail("a bad redirect") })
        continue
      }
      if (res.status !== 200) return yield* fail(`the server answered ${res.status}`)
      if (res.body.length > options.maxBytes && !options.truncate) return yield* fail("the file is too big")
      return { bytes: res.body, url: current, contentType: res.contentType }
    }
  }).pipe(Effect.timeoutOrElse({ duration: "10 seconds", orElse: () => Effect.fail(fail("it took too long")) }))
}

/** The remote-image proxy (SPEC "Remote images"): `fetchRemote` at 10 MB or less, and the bytes must sniff as an image. */
export const fetchImage = (url: string, maxBytes = MAX_REMOTE_BYTES) =>
  fetchRemote(url, { accept: "image/*", maxBytes: Math.min(maxBytes, MAX_REMOTE_BYTES) }).pipe(
    Effect.flatMap(({ bytes }) => {
      const contentType = sniffImage(bytes)
      return contentType
        ? Effect.succeed({ bytes, contentType })
        : Effect.fail(new Invalid({ message: `Couldn't fetch ${url}: that is not a jpeg, png, webp or gif image` }))
    }),
  )

/** A fetched image's file name: the URL's last path segment, decoded when it can be (`%FF` stays as it is), else "image". */
export const remoteName = (url: string): string => {
  const last = new URL(url).pathname.split("/").pop() || "image"
  try {
    return decodeURIComponent(last).slice(0, 255)
  } catch {
    return last.slice(0, 255)
  }
}
