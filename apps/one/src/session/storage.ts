// Ported from apps/web/src/client/session.ts. The session token and small device preferences live in
// localStorage (a portable global on web and native). Storage can throw (private mode, blocked site data),
// so every access is guarded and falls back to "nothing saved".
import type { TokenStore } from "@nawah/client"
import { Effect } from "effect"

const TOKEN = "nawah.session"

const get = (key: string): string | null => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null
  }
}

const set = (key: string, value: string | null): void => {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key)
    else globalThis.localStorage?.setItem(key, value)
  } catch {
    // storage unavailable: the value lasts until reload
  }
}

export const readToken = () => get(TOKEN)
export const writeToken = (token: string | null) => set(TOKEN, token)

/** Small device preferences (theme, list width, …), under `nawah.<key>`. */
export const readPref = (key: string) => get(`nawah.${key}`)
export const writePref = (key: string, value: string | null) => set(`nawah.${key}`, value)

/** The one session of this device, for `layerReal`. */
export const localTokens: TokenStore = {
  get: Effect.sync(readToken),
  set: (token) => Effect.sync(() => writeToken(token)),
}
