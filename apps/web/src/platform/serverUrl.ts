/** `value` as a server URL without a trailing slash, or null when it isn't one with a host (e.g. "https://"). */
export const parseServerUrl = (value: string | undefined): string | null => {
  try {
    return value && new URL(value).host ? value.replace(/\/+$/, "") : null
  } catch {
    return null
  }
}

/** Where the Nawah server is (SPEC §10.1): `VITE_NAWAH_URL`, else the same origin, else the local server inside T3 desktop. */
export const serverUrl = (o: { readonly env: string | undefined; readonly origin: string; readonly t3: boolean }) =>
  parseServerUrl(o.env) ?? (o.t3 ? "http://localhost:4410" : o.origin)
