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

/** A mention picker row; `guest`: a Bot that isn't a member here and answers as a guest. */
export type MentionCandidate = Who & { readonly guest?: true }

/**
 * People and Bots of this conversation whose handle or name starts with the query. Me excluded. Then guest
 * Bots (`bots.guests`, already matched by the server) that aren't listed yet, at most 5.
 */
export const mentionCandidates = (
  members: ReadonlyArray<Who>,
  query: string,
  meId: string | null,
  guests: ReadonlyArray<Who> = [],
  /** People in my Contacts (`contactIds`) are listed before the others. */
  contacts: ReadonlySet<string> = new Set(),
): ReadonlyArray<MentionCandidate> => {
  const listed = memberCandidates(members, query, meId, contacts)
  const ids = new Set(members.map((w) => w.id))
  return [
    ...listed,
    ...guests
      .filter((w) => !ids.has(w.id))
      .slice(0, 5)
      .map((w) => ({ ...w, guest: true as const })),
  ]
}

const memberCandidates = (
  members: ReadonlyArray<Who>,
  query: string,
  meId: string | null,
  contacts: ReadonlySet<string>,
) => {
  const matching = members
    .filter((w) => w.id !== meId && w.handle !== "")
    .filter(
      (w) =>
        w.handle.startsWith(query) ||
        w.name
          .toLowerCase()
          .split(/\s+/)
          .some((part) => part.startsWith(query)),
    )
  // Contacts first, before the cut to six.
  return [...matching.filter((w) => contacts.has(w.id)), ...matching.filter((w) => !contacts.has(w.id))].slice(0, 6)
}

export const applyMention = (draft: string, start: number, handle: string) => `${draft.slice(0, start)}@${handle} `
