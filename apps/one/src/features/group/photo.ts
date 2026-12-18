// The Group photo upload encoding (apps/web/src/app/commands.ts squarePhoto), shared by ./square.ts and ./square.web.ts.
export const PHOTO_SIZE = 512
export const QUALITIES = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4]

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

/** Base64 without `btoa` (not on every native engine). */
export const bytesToBase64 = (b: Uint8Array) => {
  let s = ""
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0)
    s += B64[n >> 18]! + B64[(n >> 12) & 63]!
    s += i + 1 < b.length ? B64[(n >> 6) & 63]! : "="
    s += i + 2 < b.length ? B64[n & 63]! : "="
  }
  return s
}
