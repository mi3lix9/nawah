import { DELETED_HANDLE } from "@nawah/contracts"

interface Span {
  readonly start: number
  readonly end: number
}
export interface Mentioned<S extends Span> {
  readonly body: string
  readonly mentions: ReadonlyArray<Span & { readonly memberId: string }>
  readonly stickers: ReadonlyArray<S>
}

/**
 * A text of somebody else that mentions `personId`: `@handle` becomes `@deleted_account`, still a mention of the same
 * id, so it never means whoever takes the handle next. What stands behind it moves along.
 */
export const unname = <S extends Span>(text: Mentioned<S>, personId: string): Mentioned<S> => {
  const name = `@${DELETED_HANDLE}`
  const theirs = text.mentions.filter((m) => m.memberId === personId).sort((a, b) => a.start - b.start)
  let body = ""
  let at = 0
  for (const m of theirs) {
    body += text.body.slice(at, m.start) + name
    at = m.end
  }
  body += text.body.slice(at)
  const moved = <T extends Span>(s: T): T => {
    const by = theirs.filter((m) => m.end <= s.start).reduce((sum, m) => sum + name.length - (m.end - m.start), 0)
    const start = s.start + by
    return { ...s, start, end: start + (theirs.includes(s as never) ? name.length : s.end - s.start) }
  }
  return { body, mentions: text.mentions.map(moved), stickers: text.stickers.map(moved) }
}
