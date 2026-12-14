/** Where the Nawah server is (SPEC §10.1): `VITE_NAWAH_URL`, else the same origin, else the local server inside T3 desktop. */
export const serverUrl = (o: { readonly env: string | undefined; readonly origin: string; readonly t3: boolean }) =>
  o.env || (o.t3 ? "http://localhost:4410" : o.origin)
