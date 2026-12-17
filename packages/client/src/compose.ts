// Composer and message text helpers for any platform (web, phone). Pure, no DOM.
import { MAX_BODY } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { tClient } from "./messages.ts"
import type { Who } from "./select.ts"

/** Longer than the server takes (`MessageBody`), counted the way it is sent: trimmed. */
export const overLimit = (text: string) => text.trim().length > MAX_BODY

/** "Too long: 4,100 / 4,000 characters", or null. */
export const tooLongWords = (text: string) =>
  overLimit(text)
    ? tClient("compose.tooLong", { length: formatNumber(text.trim().length), max: formatNumber(MAX_BODY) })
    : null

/** The `@abc` being typed at the end of the draft, if any. */
export const mentionQuery = (draft: string): { readonly query: string; readonly start: number } | null => {
  const m = /(^|[\s(])@([a-z0-9_]{0,30})$/i.exec(draft)
  return m ? { query: m[2]!.toLowerCase(), start: m.index + m[1]!.length } : null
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
