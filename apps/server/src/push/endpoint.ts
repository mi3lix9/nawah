import { Effect } from "effect"
import { isIP } from "node:net"
import { isBlockedAddress } from "../media/address.ts"
import { Remote } from "../media/Remote.ts"
import { PushHttp, PushHttpError } from "./PushHttp.ts"

const LOCAL = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/

/**
 * A web push address, if it may be one at all: https on the normal port, a public-looking host name, no user or
 * password. The user gives us this URL, so where its name leads is checked again at every send (`postPublic`).
 */
export const parseEndpoint = (raw: string): URL | null => {
  if (!URL.canParse(raw)) return null
  const url = new URL(raw)
  // A URL drops the port that is its protocol's own, and writes any form of an IPv4 address as a dotted one.
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return null
  const host = url.hostname.replace(/\.$/, "")
  if (host.startsWith("[") || isIP(host) !== 0 || !host.includes(".") || LOCAL.test(host)) return null
  return url
}

/**
 * POSTs to a public https host: every address the name resolves to must be public, and the request goes to the one that
 * was checked, so a second DNS answer can't lead it elsewhere. Redirects aren't followed.
 */
export const postPublic = Effect.fnUntraced(function* (
  address: string,
  request: { readonly headers: Readonly<Record<string, string>>; readonly body: Uint8Array | string },
) {
  const http = yield* PushHttp
  const remote = yield* Remote
  const url = parseEndpoint(address)
  if (url === null) return yield* new PushHttpError({ reason: "that address is not allowed", retry: false })
  // The name's own DNS server may be the slow one, so looking it up counts too.
  return yield* Effect.gen(function* () {
    const ips = yield* remote
      .resolve(url.hostname)
      .pipe(Effect.mapError(() => new PushHttpError({ reason: "the host does not resolve", retry: true })))
    if (ips.length === 0 || ips.some(isBlockedAddress))
      return yield* new PushHttpError({ reason: "that address is not allowed", retry: false })
    return yield* http.post({ url, ip: ips[0]!, ...request })
  }).pipe(
    Effect.timeoutOrElse({
      duration: "10 seconds",
      orElse: () => Effect.fail(new PushHttpError({ reason: "it took too long", retry: true })),
    }),
  )
})
