import type { Account } from "../../accounts/accounts.ts"
import { normalizeServerUrl } from "../../accounts/accounts.ts"

/** The link the Invite sheet shares: opens this app on the invite's server. */
export const inviteLink = (serverUrl: string, code: string) =>
  `nawah://join/${encodeURIComponent(code)}?server=${encodeURIComponent(serverUrl)}`

/**
 * An invite from a link: `nawah://join/<code>?server=…`, Expo Go's `exp://…/--/join/<code>`, an app path
 * `/join/<code>`, or the web's `https://…/#/join/<code>` (web links name the web app, not the server: null).
 */
export const parseInvite = (url: string): Invite | null => {
  const m = /(?:^nawah:\/\/|^\/|\/--\/|#\/)join\/([A-Za-z0-9_-]+)\/?(?:\?([^#]*))?$/.exec(url.trim())
  if (!m) return null
  const server = (m[2] ?? "")
    .split("&")
    .map((kv) => kv.split("="))
    .find(([k]) => k === "server")?.[1]
  return { code: m[1]!, server: server ? decodeServer(server) : null }
}

/** A malformed escape (`%`, `%E0%A4%A`) is no server, not a crash. */
const decodeServer = (raw: string) => {
  try {
    return normalizeServerUrl(decodeURIComponent(raw))
  } catch {
    return null
  }
}

export type Invite = { readonly code: string; readonly server: string | null }

export const joinPath = (i: Invite) => `/join/${i.code}${i.server ? `?server=${encodeURIComponent(i.server)}` : ""}`

// The invite that sent the person to sign in; sign-in opens it next.
let pending: Invite | null = null
export const rememberInvite = (i: Invite | null) => void (pending = i)
export const peekInvite = () => pending
export const takeInvite = () => {
  const i = pending
  pending = null
  return i
}

/** Which account opens an invite: the active one, another one already on that server, or a new sign-in. */
export const inviteAccount = (
  accounts: ReadonlyArray<Account>,
  active: Account,
  server: string | null,
): { readonly _tag: "active" } | { readonly _tag: "switch"; readonly account: Account } | { readonly _tag: "add" } => {
  if (server === null || server === active.serverUrl) return { _tag: "active" }
  const other = accounts.find((a) => a.serverUrl === server)
  return other ? { _tag: "switch", account: other } : { _tag: "add" }
}
