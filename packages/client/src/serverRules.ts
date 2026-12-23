// What the server owner's rules (specs/server-owner) change in the app. The server enforces every rule; these only
// hide what is off, or say no before a request would.
import { RUNTIME_MODES, type RuntimeMode, type ServerRules, stricterMode } from "@nawah/contracts"
import { tClient } from "./messages.ts"
import type { Store } from "./store.ts"

export type Ruled = Pick<Store, "server">

/** Channels and the Feed exist on this server. */
export const channelsOn = (store: Ruled): boolean => store.server.rules.channels
/** Bots may answer people outside, through Connections. */
export const connectionsOn = (store: Ruled): boolean => store.server.rules.connections

/** The permission modes a Bot may run at here, strictest first. */
export const allowedModes = (store: Ruled): ReadonlyArray<RuntimeMode> =>
  RUNTIME_MODES.slice(0, RUNTIME_MODES.indexOf(store.server.rules.botMaxAccess) + 1)

/** The mode a Bot really runs at: its own, or the server's highest when that is stricter. */
export const cappedMode = (store: Ruled, mode: RuntimeMode): RuntimeMode =>
  stricterMode(mode, store.server.rules.botMaxAccess)

/** Some modes can't be picked here. */
export const modesCapped = (store: Ruled): boolean => allowedModes(store).length < RUNTIME_MODES.length

/** Why a file of `bytes` can't be sent here (the limit is in the words), or null when it can. */
export const fileTooBig = (rules: ServerRules, bytes: number): string | null =>
  bytes > rules.maxFileMb * 1024 * 1024 ? tClient("file.tooBig", { mb: String(rules.maxFileMb) }) : null
