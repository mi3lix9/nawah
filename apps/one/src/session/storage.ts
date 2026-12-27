// Ported from apps/web/src/client/session.ts. The session token and small device preferences live in
// localStorage on the web, One.Storage on native. Storage can throw (private mode, blocked site data),
// so every access is guarded and falls back to "nothing saved".
import type { TokenStore } from "@nawah/client"
import { Effect } from "effect"
import { One } from "one"

const TOKEN = "nawah.session"

// Native keeps these in One.Storage (SharedPreferences on Android): its `localStorage` is gone after a restart.
const store = () => (process.env.ONE_PLATFORM === "web" ? globalThis.localStorage : One.Storage)

const get = (key: string): string | null => {
  try {
    return store()?.getItem(key) ?? null
  } catch {
    return null
  }
}

/** False when it isn't there afterwards: storage is full, or not to be had. The value then lasts until reload. */
const set = (key: string, value: string | null): boolean => {
  try {
    if (value === null) store()?.removeItem(key)
    else store()?.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export const readToken = () => get(TOKEN)
export const writeToken = (token: string | null): void => void set(TOKEN, token)

/** Small device preferences (theme, list width, …), under `nawah.<key>`. */
export const readPref = (key: string) => get(`nawah.${key}`)
export const writePref = (key: string, value: string | null) => set(`nawah.${key}`, value)

/** The names of the preferences there are. */
export const prefKeys = (): ReadonlyArray<string> => {
  try {
    const keys = process.env.ONE_PLATFORM === "web" ? Object.keys(globalThis.localStorage) : One.Storage.getAllKeys()
    return keys.flatMap((k) => (k.startsWith("nawah.") ? [k.slice(6)] : []))
  } catch {
    return []
  }
}

/** The one session of this device, for `layerReal`. */
export const localTokens: TokenStore = {
  get: Effect.sync(readToken),
  set: (token) => Effect.sync(() => void writeToken(token)),
}
