// Contacts, privacy and blocking, for views on any platform (web, One, phone). Pure, no DOM: reducers over the Store
// that an app applies to what `contacts.*`, `privacy.*` and `blocks.*` answered, and selectors over it. SPEC permissions §B.
import { perStore } from "./perStore.ts"
import type { Message, Person, PersonWithStatus, PrivacyKey, PrivacyRule, PrivacySettings } from "@nawah/contracts"
import { messageText } from "./html.ts"
import { tClient } from "./messages.ts"
import type { Store } from "./store.ts"

// ---- naming -------------------------------------------------------------------------------------------

/**
 * What to call someone: my own name for them when they're in my Contacts, else the name they gave themselves; for a
 * deleted account, that it is one, in the app's language.
 */
export const shownName = (person: Pick<Person, "displayName" | "contact" | "deleted">): string =>
  person.deleted ? tClient("who.deleted") : (person.contact?.name ?? person.displayName)

/** The same person's copies everywhere the store keeps them take this `contact` (null: not in my Contacts). */
const withContact = (store: Store, personId: string, contact: Person["contact"]): Store => {
  const swap = <T extends { person: Person }>(p: T): T =>
    p.person.id === personId ? { ...p, person: { ...p.person, contact } } : p
  const swapMembers = <T extends { members: { people: ReadonlyArray<{ person: Person }> } }>(x: T): T => ({
    ...x,
    members: { ...x.members, people: x.members.people.map(swap) },
  })
  return {
    ...store,
    me: store.me && swap(store.me),
    home: store.home.map((row) => (row.type === "conversation" ? swapMembers(row) : row)),
    conversations: Object.fromEntries(Object.entries(store.conversations).map(([k, v]) => [k, swapMembers(v)])),
    blocked: store.blocked.map(swap),
  }
}

const byShownName = (a: PersonWithStatus, b: PersonWithStatus) =>
  shownName(a.person).toLowerCase().localeCompare(shownName(b.person).toLowerCase()) ||
  (a.person.id < b.person.id ? -1 : 1)

// ---- Contacts -----------------------------------------------------------------------------------------

/** A page of `contacts.list`. `replace` (the first page, or a new search) starts the list over; otherwise the page joins it. */
export const loadContacts = (store: Store, page: ReadonlyArray<PersonWithStatus>, replace: boolean): Store => {
  const ids = new Set(page.map((p) => p.person.id as string))
  const kept = replace ? [] : store.contacts.filter((p) => !ids.has(p.person.id))
  return { ...store, contacts: [...kept, ...page].sort(byShownName) }
}

/** After `contacts.add` or `contacts.rename`: the person is in my Contacts under this name, in the list and everywhere they show. */
export const setContact = (store: Store, person: PersonWithStatus): Store => {
  const next = withContact(store, person.person.id, person.person.contact)
  const without = next.contacts.filter((p) => p.person.id !== person.person.id)
  return { ...next, contacts: [...without, person].sort(byShownName) }
}

/** After `contacts.remove`. */
export const dropContact = (store: Store, personId: string): Store => ({
  ...withContact(store, personId, null),
  contacts: store.contacts.filter((p) => p.person.id !== personId),
})

/** Everyone I know to be in my Contacts: the loaded list, and any person the store shows with a `contact`. */
export const contactIds = perStore((store): ReadonlySet<string> => {
  const ids = new Set(store.contacts.map((p) => p.person.id as string))
  const see = (p: PersonWithStatus) => {
    if (p.person.contact) ids.add(p.person.id)
  }
  if (store.me) see(store.me)
  for (const row of store.home) if (row.type === "conversation") row.members.people.forEach(see)
  for (const c of Object.values(store.conversations)) c.members.people.forEach(see)
  return ids
})

export const isContact = (store: Store, personId: string): boolean => contactIds(store).has(personId)

/** Contacts before everyone else, each group in its own order. For the @mention and Forward pickers. */
export const contactsFirst = <T>(
  store: Store,
  items: ReadonlyArray<T>,
  personIdOf: (item: T) => string | null,
): Array<T> => {
  const ids = contactIds(store)
  const mine = (item: T) => {
    const id = personIdOf(item)
    return id !== null && ids.has(id)
  }
  return [...items.filter(mine), ...items.filter((i) => !mine(i))]
}

// ---- Privacy ------------------------------------------------------------------------------------------

/** After `privacy.get`, `privacy.set` or `privacy.setReadReceipts`: all my settings. */
export const setPrivacy = (store: Store, settings: PrivacySettings): Store => ({ ...store, privacy: settings })

/** My rule for one key. */
export const privacyRule = (store: Store, key: PrivacyKey): PrivacyRule => store.privacy[key]

// ---- Blocking -----------------------------------------------------------------------------------------

/** A page of `blocks.list`. `replace` starts the list over; otherwise the page joins it (newest first). */
export const loadBlocked = (store: Store, page: ReadonlyArray<PersonWithStatus>, replace: boolean): Store => {
  const ids = new Set(page.map((p) => p.person.id as string))
  const kept = replace ? [] : store.blocked.filter((p) => !ids.has(p.person.id))
  return { ...store, blocked: [...kept, ...page] }
}

/** After `blocks.add`: they lead the list. */
export const addBlocked = (store: Store, person: PersonWithStatus): Store => ({
  ...store,
  blocked: [person, ...store.blocked.filter((p) => p.person.id !== person.person.id)],
})

/** After `blocks.remove`. */
export const removeBlocked = (store: Store, personId: string): Store => ({
  ...store,
  blocked: store.blocked.filter((p) => p.person.id !== personId),
})

/** I blocked this person (or Bot id: never). */
type Blocks = Pick<Store, "blocked">
export const isBlockedByMe = (store: Blocks, memberId: string): boolean =>
  memberId.startsWith("p_") && store.blocked.some((p) => p.person.id === memberId)

/**
 * A message or comment from someone I blocked. Where we both still are I get it, a moderator too; the view shows
 * `blockedLine` in its place, which opens on a tap (specs/safety/FILTER-AND-BLOCK.md §2).
 */
export const isFromBlocked = (store: Blocks, message: { readonly authorId: string }): boolean =>
  isBlockedByMe(store, message.authorId)

/** What stands for the words of someone I blocked: "Message from someone you blocked". */
export const blockedLine = (): string => tClient("blocked.message")

/** A message's words where it is only pointed at (a quote, a pin, a Thread's name): never those of someone I blocked. */
export const shownText = (store: Blocks, m: Message): string =>
  isFromBlocked(store, m) ? blockedLine() : messageText(m)

/** A message's reactions without those of people I blocked. */
export const shownReactions = (store: Blocks, m: Pick<Message, "reactions">): Message["reactions"] => {
  if (store.blocked.length === 0 || !m.reactions.some((r) => r.memberIds.some((id) => isBlockedByMe(store, id))))
    return m.reactions
  return m.reactions.flatMap((r) => {
    const memberIds = r.memberIds.filter((id) => !isBlockedByMe(store, id))
    return memberIds.length === 0 ? [] : [{ ...r, memberIds }]
  })
}

/** Who is typing in a conversation or a Thread (its first message's id): never me, nor someone I blocked. */
export const typingIn = (store: Store, where: string): ReadonlyArray<string> =>
  Object.keys(store.typing[where] ?? {}).filter((id) => id !== store.me?.person.id && !isBlockedByMe(store, id))

/** My Inbox without the mentions, replies and pins of people I blocked; the server leaves them out too. */
export const shownInbox = (store: Store): Store["inbox"] =>
  store.blocked.length === 0
    ? store.inbox
    : store.inbox.filter((i) => (i.kind !== "mention" && i.kind !== "reply") || !isBlockedByMe(store, i.actorId))

// ---- Chat requests ------------------------------------------------------------------------------------

/** From a stranger whose Chat I haven't accepted: its pictures, files and links stay covered until I do. */
export const isCovered = (store: Store, m: Pick<Message, "conversationId" | "authorId">): boolean => {
  const me = store.me?.person.id
  if (me === undefined || (m.authorId as string) === me) return false
  const open = store.conversations[m.conversationId]?.conversation
  const row = open ? null : store.home.find((r) => r.type === "conversation" && r.conversation.id === m.conversationId)
  const request = open ? open.request : row?.type === "conversation" ? row.conversation.request : null
  return request?.to === me
}

/** A Markdown link with its address, or an address alone. */
const ADDRESS = /\[[^\]\n]*\]\([^)\s]*\)|(?:https?:\/\/|www\.)[^\s<>"'`]+/gi

/** A covered message as it may be drawn: "Link hidden" for each link, an emoji for each sticker, no page's preview. */
export const covered = (m: Message): Message => ({
  ...m,
  body: m.body.replace(ADDRESS, () => tClient("covered.link")),
  stickers: [],
  linkPreview: null,
})
