/**
 * Finds `@handle` tokens in a message body. Shared by the server (to resolve
 * mentions) and the web composer (to highlight them), so both agree.
 * A mention starts the body or follows whitespace or "(", and ends at a char
 * that can't be in a handle.
 */
export const findMentionTokens = (body: string): ReadonlyArray<{ handle: string; start: number; end: number }> => {
  const out: Array<{ handle: string; start: number; end: number }> = []
  // Case-insensitive: `@Ann` mentions `ann`.
  for (const m of body.matchAll(/(^|[\s(])@([a-z0-9_]{3,30})(?![a-z0-9_])/gi)) {
    const start = m.index + m[1]!.length
    out.push({ handle: m[2]!.toLowerCase(), start, end: start + 1 + m[2]!.length })
  }
  return out
}
