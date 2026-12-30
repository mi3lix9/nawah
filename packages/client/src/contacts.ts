// Contacts, privacy and blocking, for views on any platform (web, One, phone). Pure, no DOM: reducers over the Store
// that an app applies to what `contacts.*`, `privacy.*` and `blocks.*` answered, and selectors over it. SPEC permissions §B.
import { perStore } from "./perStore.ts"
import type { Person, PersonWithStatus, PrivacyKey, PrivacyRule, PrivacySettings } from "@nawah/contracts"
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
export const isBlockedByMe = (store: Store, memberId: string): boolean =>
  memberId.startsWith("p_") && store.blocked.some((p) => p.person.id === memberId)

/**
 * A message from someone I blocked: in a Group we share I still get it, but the view folds it to "Message from a
 * blocked person" with a Show button, per message.
 */
export const isFromBlocked = (store: Store, message: { readonly authorId: string }): boolean =>
  isBlockedByMe(store, message.authorId)
