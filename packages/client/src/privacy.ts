// Words and choices for the Contacts, Privacy and Blocked people screens, the same on every app. Pure, no DOM.
// SPEC permissions §B (UI).
import {
  type ConversationKind,
  type LastSeen,
  PRIVACY_KEYS,
  type PersonWithStatus,
  type PrivacyBase,
  type PrivacyKey,
  type PrivacyRule,
} from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { contactIds, shownName } from "./contacts.ts"
import { tClient } from "./messages.ts"
import { presenceOf, presenceWords, sameDay, timeLabel } from "./select.ts"
import type { Store } from "./store.ts"

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** The six keys, in the order Settings › Privacy and safety › Privacy lists them. */
export const PRIVACY_ORDER: ReadonlyArray<PrivacyKey> = PRIVACY_KEYS
export const PRIVACY_BASE_ORDER: ReadonlyArray<PrivacyBase> = ["everybody", "contacts", "nobody"]

/** When someone was last online, as their privacy lets me see it: the live copy first. */
export const lastSeenOf = (store: Store, p: PersonWithStatus): LastSeen | null =>
  (store.presence[p.person.id] ?? p.status).lastSeen ?? null

/** "last seen 5 minutes ago", "today at 14:05", "yesterday at 14:05", "Dec 3", or a rounded time. */
export const lastSeenWords = (seen: LastSeen, now: number): string => {
  if ("approx" in seen) return tClient(`lastSeen.${seen.approx}`)
  const ago = now - seen.at
  if (ago < MINUTE) return tClient("lastSeen.justNow")
  if (ago < HOUR) return tClient("lastSeen.minutes", { count: Math.floor(ago / MINUTE) })
  if (sameDay(seen.at, now)) return tClient("lastSeen.today", { time: timeLabel(seen.at) })
  if (sameDay(seen.at, now - 86_400_000)) return tClient("lastSeen.yesterday", { time: timeLabel(seen.at) })
  const date = new Date(seen.at).toLocaleDateString(intlTag(), {
    month: "short",
    day: "numeric",
    ...(new Date(seen.at).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
  })
  return tClient("lastSeen.date", { date })
}

/** A person's line under their name: Online, Away, Do not disturb, or when they were last seen (Offline if unknown). */
export const statusWords = (store: Store, p: PersonWithStatus, now: number): string => {
  if (p.person.deleted) return tClient("who.deletedText")
  const presence = presenceOf(store, p)
  if (presence !== "offline") return presenceWords(presence)
  const seen = lastSeenOf(store, p)
  return seen ? lastSeenWords(seen, now) : presenceWords("offline")
}

// ---- Privacy pages ------------------------------------------------------------------------------------

/** Which exception lists a base shows: "Always allow" unless everybody, "Never allow" unless nobody. */
export const exceptionLists = (base: PrivacyBase) => ({ allow: base !== "everybody", deny: base !== "nobody" })

/** A rule's line on that page: "My contacts (−1, +2)". Lists the base hides don't count. */
export const privacySummary = (rule: PrivacyRule): string => {
  const base = tClient(`privacy.base.${rule.base}`)
  const shows = exceptionLists(rule.base)
  const allow = shows.allow ? rule.allow.length : 0
  const deny = shows.deny ? rule.deny.length : 0
  if (allow && deny) return tClient("privacy.summaryBoth", { base, allow, deny })
  if (allow) return tClient("privacy.summaryAllow", { base, allow })
  if (deny) return tClient("privacy.summaryDeny", { base, deny })
  return base
}

/** The rule with `ids` added to one list; they leave the other one, so a person is never in both. */
export const withExceptions = (rule: PrivacyRule, list: "allow" | "deny", ids: ReadonlyArray<string>): PrivacyRule => {
  const other = list === "allow" ? "deny" : "allow"
  const add = ids.filter((id) => !rule[list].includes(id as never))
  return {
    ...rule,
    [list]: [...rule[list], ...add],
    [other]: rule[other].filter((id) => !ids.includes(id)),
  } as PrivacyRule
}

export const withoutException = (rule: PrivacyRule, list: "allow" | "deny", id: string): PrivacyRule => ({
  ...rule,
  [list]: rule[list].filter((x) => x !== id),
})

// ---- people I know ------------------------------------------------------------------------------------

/**
 * Everyone the store knows, for a person picker: my Contacts first, then people from my Chats and Groups, each by the
 * name I see; never me. `query` narrows by name, their own name or handle.
 */
export const knownPeople = (store: Store, query = ""): Array<PersonWithStatus> => {
  const byId = new Map<string, PersonWithStatus>()
  const see = (p: PersonWithStatus) => {
    if (p.person.id === store.me?.person.id) return
    const had = byId.get(p.person.id)
    // The copy that knows the contact name wins.
    if (!had || (!had.person.contact && p.person.contact)) byId.set(p.person.id, p)
  }
  store.contacts.forEach(see)
  for (const row of store.home) if (row.type === "conversation") row.members.people.forEach(see)
  for (const c of Object.values(store.conversations)) c.members.people.forEach(see)
  const q = query.trim().toLowerCase().replace(/^@/, "")
  const matches = (p: PersonWithStatus) =>
    q === "" ||
    shownName(p.person).toLowerCase().includes(q) ||
    p.person.displayName.toLowerCase().includes(q) ||
    p.person.handle.toLowerCase().includes(q)
  const ids = contactIds(store)
  const byName = (a: PersonWithStatus, b: PersonWithStatus) =>
    shownName(a.person).toLowerCase().localeCompare(shownName(b.person).toLowerCase())
  const all = [...byId.values()].filter(matches)
  return [
    ...all.filter((p) => ids.has(p.person.id)).sort(byName),
    ...all.filter((p) => !ids.has(p.person.id)).sort(byName),
  ]
}

/** Known people plus `found` (a `people.search` answer) not already listed, still contacts first. */
export const pickerPeople = (
  store: Store,
  query: string,
  found: ReadonlyArray<PersonWithStatus>,
): Array<PersonWithStatus> => {
  const known = knownPeople(store, query)
  const ids = new Set(known.map((p) => p.person.id as string))
  const extra = found.filter((p) => !ids.has(p.person.id) && p.person.id !== store.me?.person.id)
  return [...known, ...extra]
}

/** The 1:1 Chat's other person, when I blocked them: the composer gives way to "You blocked this person". */
export const blockedPartner = (store: Store, kind: ConversationKind, people: ReadonlyArray<PersonWithStatus>) => {
  if (kind !== "chat") return null
  const others = people.filter((p) => p.person.id !== store.me?.person.id)
  const other = others.length === 1 ? others[0] : undefined
  return other && store.blocked.some((b) => b.person.id === other.person.id) ? other : null
}

/** A person as the store last knew them, by id: for names in privacy lists. */
export const personById = (store: Store, id: string): PersonWithStatus | null => {
  const hit = (list: ReadonlyArray<PersonWithStatus>) => list.find((p) => p.person.id === id)
  const found =
    hit(store.contacts) ??
    hit(store.blocked) ??
    store.home.flatMap((r) => (r.type === "conversation" ? r.members.people : [])).find((p) => p.person.id === id) ??
    Object.values(store.conversations)
      .flatMap((c) => c.members.people)
      .find((p) => p.person.id === id)
  return found ?? null
}
