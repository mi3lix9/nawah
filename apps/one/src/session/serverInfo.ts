// The server's rules as last heard (`GET /api/info`), kept on the device so the first paint already knows a workspace
// from an open server, and the starting language and accent are right before the server answers.
import { ServerInfo, UNKNOWN_SERVER } from "@nawah/contracts"
import { Option, Schema } from "effect"
import type { Server } from "./server.ts"
import { readPref, writePref } from "./storage.ts"

const KEY = "serverInfo"
const Saved = Schema.fromJsonString(Schema.Struct({ url: Schema.String, info: ServerInfo }))

const urlOf = (server: Server | null) => (server?.kind === "real" ? server.url : null)

/** What `server` last said; null when it never answered this device. */
export const savedInfo = (server: Server | null): ServerInfo | null => {
  const url = urlOf(server)
  const saved = Schema.decodeUnknownOption(Saved)(readPref(KEY) ?? "")
  return Option.isSome(saved) && saved.value.url === url ? saved.value.info : null
}

/** What this device knows about `server`; an open server until it answered once. */
export const knownInfo = (server: Server | null): ServerInfo => savedInfo(server) ?? UNKNOWN_SERVER

export const rememberInfo = (server: Server | null, info: ServerInfo) => {
  const url = urlOf(server)
  if (url !== null) writePref(KEY, Schema.encodeSync(Saved)({ url, info }))
}
