// The session token lives in localStorage. Storage can throw (private mode,
// blocked site data), so every access is guarded and falls back to "no session".
import { Effect } from "effect"
import type { TokenStore } from "@nawah/client"

const KEY = "nawah.session"

export const readToken = (): string | null => {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? null
  } catch {
    return null
  }
}

export const writeToken = (token: string | null): void => {
  try {
    if (token === null) globalThis.localStorage?.removeItem(KEY)
    else globalThis.localStorage?.setItem(KEY, token)
  } catch {
    // storage unavailable: the session lasts until reload
  }
}

/** Small device preferences (theme, list width). Same guards. */
export const readPref = (key: string): string | null => {
  try {
    return globalThis.localStorage?.getItem(`nawah.${key}`) ?? null
  } catch {
    return null
  }
}

export const writePref = (key: string, value: string): void => {
  try {
    globalThis.localStorage?.setItem(`nawah.${key}`, value)
  } catch {
    // ignore
  }
}

/** The one session of this browser, for `layerReal`. */
export const localTokens: TokenStore = {
  get: Effect.sync(readToken),
  set: (token) => Effect.sync(() => writeToken(token)),
}
