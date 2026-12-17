import { tClient } from "./messages.ts"
import { ServerInfo } from "@nawah/contracts"
import { Effect, Schema } from "effect"

export class InvalidServerUrl extends Schema.TaggedError<InvalidServerUrl>()("InvalidServerUrl", {
  message: Schema.String,
}) {}
export class ServerUnreachable extends Schema.TaggedError<ServerUnreachable>()("ServerUnreachable", {
  message: Schema.String,
}) {}
export class NotANawahServer extends Schema.TaggedError<NotANawahServer>()("NotANawahServer", {
  message: Schema.String,
}) {}

/**
 * Trim, default to https, lowercase scheme and host, keep port + path prefix; drop query and hash.
 * Any host characters but userinfo (`@`), so IDN (`bücher.de`) and `my_host` work; fetch punycodes them.
 * Null when it isn't an http(s) address. No `URL`: React Native's has no `URL.parse` and keeps the host's case.
 */
export const normalizeServerUrl = (input: string): string | null => {
  const m =
    /^(?:([a-z][a-z0-9+.-]*):\/\/)?([^\s/?#@:[\]]+(?::\d{1,5})?|\[[0-9a-f:.]+\](?::\d{1,5})?)(\/[^?#\s]*)?(?:[?#]\S*)?$/i.exec(
      input.trim(),
    )
  const scheme = (m?.[1] ?? "https").toLowerCase()
  if (!m || (scheme !== "http" && scheme !== "https")) return null
  return `${scheme}://${m[2]!.toLowerCase()}${(m[3] ?? "").replace(/\/+$/, "")}`
}

const decodeInfo = Schema.decodeUnknownOption(ServerInfo)

/**
 * Checks that `input` is a Nawah server: `GET <url>/api/info` within 5 seconds.
 * Typed without a scheme and https is unreachable: tries http once (a LAN server, `10.0.2.2:4450`).
 */
export const probeServer = (input: string) =>
  Effect.gen(function* () {
    const url = normalizeServerUrl(input)
    if (url === null) {
      return yield* new InvalidServerUrl({ message: tClient("fail.badUrl") })
    }
    const typedScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input.trim())
    return yield* typedScheme
      ? probe(url)
      : probe(url).pipe(
          Effect.catchTag("ServerUnreachable", (e) =>
            probe(url.replace(/^https:/, "http:")).pipe(Effect.catchTag("ServerUnreachable", () => Effect.fail(e))),
          ),
        )
  })

const probe = (url: string) =>
  Effect.gen(function* () {
    const unreachable = () =>
      new ServerUnreachable({ message: `Can't reach ${url}. Check the address and your connection.` })
    const notNawah = () => new NotANawahServer({ message: `${url} doesn't look like a Nawah server.` })
    const res = yield* Effect.tryPromise({
      try: (signal) => fetch(`${url}/api/info`, { signal }),
      catch: unreachable,
    }).pipe(Effect.timeoutOrElse({ duration: "5 seconds", orElse: () => Effect.fail(unreachable()) }))
    if (!res.ok) return yield* notNawah()
    const json = yield* Effect.tryPromise({ try: () => res.json() as Promise<unknown>, catch: notNawah })
    const info = decodeInfo(json)
    if (info._tag === "None") return yield* notNawah()
    return { url, info: info.value }
  })
