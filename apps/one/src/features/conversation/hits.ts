// Words found in a message, for showing them.

/** Text split around every case-insensitive hit of `query`, for <mark>. */
export const splitHits = (
  text: string,
  query: string,
): ReadonlyArray<{ readonly text: string; readonly hit: boolean }> => {
  const q = query.trim().toLowerCase()
  if (!q) return [{ text, hit: false }]
  const out: Array<{ text: string; hit: boolean }> = []
  const lower = text.toLowerCase()
  let at = 0
  for (let i = lower.indexOf(q); i !== -1; i = lower.indexOf(q, at)) {
    if (i > at) out.push({ text: text.slice(at, i), hit: false })
    out.push({ text: text.slice(i, i + q.length), hit: true })
    at = i + q.length
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false })
  return out
}

/** A one-line snippet that starts near the first hit, so the match is in view. */
export const snippet = (body: string, query: string, room = 40) => {
  const flat = body.replace(/\s+/g, " ").trim()
  const i = flat.toLowerCase().indexOf(query.trim().toLowerCase())
  return i > room ? `…${flat.slice(i - room)}` : flat
}
