/** Text that every store and app can keep: no NUL (Postgres refuses it) and no half of a surrogate pair. */
export const isCleanText = (text: string): boolean => !text.includes("\0") && !/[\ud800-\udfff]/u.test(text)

/** Line breaks as `\n` and no byte order mark, so a checkout on Windows reads the same as one on Linux. */
export const normalizeText = (text: string): string =>
  (text.startsWith("\ufeff") ? text.slice(1) : text).replaceAll("\r\n", "\n").replaceAll("\r", "\n")

/** UTF-8 text, or null when the bytes are something else. */
export const decodeText = (bytes: Uint8Array): string | null => {
  try {
    const text = normalizeText(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
    return isCleanText(text) ? text : null
  } catch {
    return null
  }
}

export const encodeText = (text: string): Uint8Array => new TextEncoder().encode(text)
export const byteLength = (text: string): number => encodeText(text).length

/** `automations[0].when` */
export const fieldName = (path: ReadonlyArray<PropertyKey>): string =>
  path.reduce<string>((name, key) => {
    if (typeof key === "number") return `${name}[${key}]`
    return name === "" ? String(key) : `${name}.${String(key)}`
  }, "")
