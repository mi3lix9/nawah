import { Invalid } from "@nawah/contracts"
import { type Duration, Effect } from "effect"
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

interface RemoteOptions {
  readonly accept: string
  readonly maxBytes: number
  readonly truncate?: boolean
  readonly headers?: Readonly<Record<string, string>>
  /** Follow a redirect only on the same host, for a request that carries a token or trusts only that host. */
  readonly sameOrigin?: boolean
  /** For everything together; 10 s when left out. */
  readonly timeout?: Duration.Input
}

const failed = (url: string, reason: string) => new Invalid({ message: `Couldn't fetch ${url}: ${reason}` })

/**
 * One https GET through the proxy's rules: every hop's addresses are all checked (no private, loopback, link-local,
 * CGNAT or metadata address), and the request goes to the address that was checked. At most 3 redirects, 10 s in all,
 * `maxBytes`. Invalid naming the URL otherwise. Answers whatever status the last hop had.
 */
export const requestRemote = (url: string, options: RemoteOptions) => {
  const { sameOrigin = false, timeout = "10 seconds", ...request } = options
  const fail = (reason: string) => failed(url, reason)
  return Effect.gen(function* () {
    const remote = yield* Remote
    let current = yield* Effect.try({ try: () => new URL(url), catch: () => fail("that is not a URL") })
    const { origin } = current
    for (let hop = 0; ; hop++) {
      if (current.protocol !== "https:") return yield* fail("only https is allowed")
      if (current.username || current.password) return yield* fail("a URL with a password is not allowed")
      if (sameOrigin && current.origin !== origin) return yield* fail("it redirects somewhere else")
      const host = current.hostname.replace(/^\[|\]$/g, "")
      const ips = isIP(host) ? [host] : yield* remote.resolve(host).pipe(Effect.mapError((e) => fail(e.reason)))
      if (ips.length === 0 || ips.some(isBlockedAddress)) return yield* fail("that address is not allowed")
      const res = yield* remote
        .get({ url: current, ip: ips[0]!, ...request })
        .pipe(Effect.mapError((e) => fail(e.reason)))
      if (res.status >= 300 && res.status < 400) {
        if (!res.location) return yield* fail("it redirects nowhere")
        if (hop >= MAX_REDIRECTS) return yield* fail("too many redirects")
        current = yield* Effect.try({ try: () => new URL(res.location!, current), catch: () => fail("a bad redirect") })
        continue
      }
      if (res.body.length > options.maxBytes && !options.truncate) return yield* fail("the file is too big")
      return {
        status: res.status,
        bytes: res.body,
        url: current,
        contentType: res.contentType,
        rateLimitReset: res.rateLimitReset ?? null,
      }
    }
  }).pipe(Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail(fail("it took too long")) }))
}

/** `requestRemote` for a page or a file: Invalid too when the server answers anything but 200. */
export const fetchRemote = (url: string, options: RemoteOptions) =>
  requestRemote(url, options).pipe(
    Effect.filterOrElse(
      (res) => res.status === 200,
      (res) => Effect.fail(failed(url, `the server answered ${res.status}`)),
    ),
  )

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

const FILE_TYPES = {
  script: { accept: "text/javascript, application/javascript", type: "text/javascript", is: /javascript|ecmascript/i },
  style: { accept: "text/css", type: "text/css", is: /^text\/css/i },
} as const

/** A library file of a Bot's page (`isLibraryFile`): only from the host it names, and of the kind the page uses it as. */
export const fetchPageFile = (url: string, kind: keyof typeof FILE_TYPES, maxBytes: number) => {
  const { accept, type, is } = FILE_TYPES[kind]
  return fetchRemote(url, { accept, maxBytes, sameOrigin: true }).pipe(
    Effect.flatMap(({ bytes, contentType }) =>
      is.test(contentType ?? "")
        ? Effect.succeed({ bytes, contentType: type })
        : Effect.fail(new Invalid({ message: `Couldn't fetch ${url}: that is not a ${kind}` })),
    ),
  )
}

/** A fetched image's file name: the URL's last path segment, decoded when it can be (`%FF` stays as it is), else "image". */
export const remoteName = (url: string): string => {
  const last = new URL(url).pathname.split("/").pop() || "image"
  try {
    return decodeURIComponent(last).slice(0, 255)
  } catch {
    return last.slice(0, 255)
  }
}
