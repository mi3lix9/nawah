// Server only (routes/_middleware.ts): `one serve` answers a static page with its precompressed `.br` file and
// `content-encoding: br`, so reading it with `response.text()` gives compressed bytes, not HTML.

// HTTP's names for the formats Bun's DecompressionStream reads ("brotli" and "zstd" are Bun's additions).
const formats: Record<string, string> = { br: "brotli", gzip: "gzip", deflate: "deflate", zstd: "zstd" }

/** The page's HTML, decoded; null, with the body left unread, when its encoding is one this can't read. */
export const htmlOf = async (response: Response): Promise<string | null> => {
  const encoding = response.headers.get("content-encoding")?.trim().toLowerCase()
  if (!encoding || encoding === "identity") return response.text()
  const format = formats[encoding]
  if (!format || !response.body) return null
  return new Response(response.body.pipeThrough(new DecompressionStream(format as CompressionFormat))).text()
}
