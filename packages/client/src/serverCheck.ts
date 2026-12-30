// Before a phone joins a server (specs/policies/SPEC.md §5): whether the app's publisher blocked it, and whether it has
// what the stores ask of one. Pure; what the app keeps and fetches is in apps/one/src/session/blockedServers.ts.
import type { ServerInfo } from "@nawah/contracts"
import { Option, Schema } from "effect"

const BlockedServers = Schema.fromJsonString(Schema.Struct({ hosts: Schema.Array(Schema.String) }))

/** The names in the publisher's file, `{ "hosts": ["bad.example"] }`; null when it is something else. */
export const readBlocked = (text: string): ReadonlyArray<string> | null =>
  Option.match(Schema.decodeUnknownOption(BlockedServers)(text), {
    onNone: () => null,
    onSome: ({ hosts }) => hosts.map(hostName).filter((h) => h !== ""),
  })

/** The name in an address, or a bare name: no scheme, port, path or dot at its end, and `bücher.example` as DNS has it. */
export const hostName = (address: string): string => {
  const bare = address.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
  try {
    return new URL(`http://${bare}`).hostname.toLowerCase().replace(/\.$/, "")
  } catch {
    return ""
  }
}

/** A blocked name blocks itself and everything under it, whatever the port. */
export const isBlocked = (address: string, hosts: ReadonlyArray<string>): boolean => {
  const host = hostName(address)
  return host !== "" && hosts.some((h) => host === h || host.endsWith(`.${h}`))
}

/** Why this server can't be joined; null when it can. `requireSafety`: the build's own setting. */
export const serverRefusal = (
  server: { readonly url: string; readonly info: ServerInfo },
  o: { readonly blocked: ReadonlyArray<string>; readonly requireSafety: boolean },
): "blocked" | "unsafe" | null =>
  isBlocked(server.url, o.blocked) ? "blocked" : o.requireSafety && !server.info.safety ? "unsafe" : null
