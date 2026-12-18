// The server this device talks to: the in-memory demo or a real Nawah server. Native picks it at runtime
// (backend.ts); the web is fixed to its origin (backend.web.ts).
export type Server =
  | { readonly kind: "demo" }
  | {
      readonly kind: "real"
      readonly url: string
      /** From `/api/info`; null when the server has none. */ readonly name: string | null
    }

export const demo: Server = { kind: "demo" }

/** `https://nawah.example.com:8443/x` → `nawah.example.com:8443/x`. */
export const hostOf = (url: string) => url.replace(/^[a-z]+:\/\//i, "")
