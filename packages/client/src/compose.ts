// Composer and message text helpers for any platform (web, phone). Pure, no DOM.
import { MAX_BODY } from "@nawah/contracts"
import type { Who } from "./select.ts"

/** Longer than the server takes (`MessageBody`), counted the way it is sent: trimmed. */
export const overLimit = (text: string) => text.trim().length > MAX_BODY

/** "Too long: 4,100 / 4,000 characters", or null. */
export const tooLongWords = (text: string) =>
  overLimit(text)
    ? `Too long: ${text.trim().length.toLocaleString("en-US")} / ${MAX_BODY.toLocaleString("en-US")} characters`
    : null

/** The `@abc` being typed at the end of the draft, if any. */
export const mentionQuery = (draft: string): { readonly query: string; readonly start: number } | null => {
  const m = /(^|[\s(])@([a-z0-9_]{0,30})$/.exec(draft)
  return m ? { query: m[2]!, start: m.index + m[1]!.length } : null
}

/** People and Bots of this conversation whose handle or name starts with the query. Me excluded. */
export const mentionCandidates = (members: ReadonlyArray<Who>, query: string, meId: string | null) =>
  members
    .filter((w) => w.id !== meId && w.handle !== "")
    .filter(
      (w) =>
        w.handle.startsWith(query) ||
        w.name
          .toLowerCase()
          .split(/\s+/)
          .some((part) => part.startsWith(query)),
    )
    .slice(0, 6)

export const applyMention = (draft: string, start: number, handle: string) => `${draft.slice(0, start)}@${handle} `

const URL_RE = /(https?:\/\/[^\s<>()]+)/g

/** Splits text into plain, link and @mention segments. Only the given spans are mentions. */
export const segments = (body: string, spans: ReadonlyArray<{ start: number; end: number }>) => {
  const out: Array<{ readonly kind: "text" | "link" | "mention"; readonly text: string }> = []
  const pushText = (text: string) => {
    let last = 0
    for (const m of text.matchAll(URL_RE)) {
      if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) })
      out.push({ kind: "link", text: m[0] })
      last = m.index + m[0].length
    }
    if (last < text.length) out.push({ kind: "text", text: text.slice(last) })
  }
  let at = 0
  for (const s of [...spans].sort((x, y) => x.start - y.start)) {
    if (s.start < at) continue
    pushText(body.slice(at, s.start))
    out.push({ kind: "mention", text: body.slice(s.start, s.end) })
    at = s.end
  }
  pushText(body.slice(at))
  return out
}
