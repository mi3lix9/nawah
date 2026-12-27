// Contacts, privacy and blocking calls (web apps/web/src/app/commands.ts): none of them push live events, so each
// answer is applied to the store here. Errors come back as rejected promises with the server's words.
import {
  dropContact,
  isContact,
  loadBlocked,
  loadContacts,
  personById,
  privacyRule,
  removeBlocked,
  setContact,
  setPrivacy,
  shownName,
} from "@nawah/client"
import type { Person, PersonWithStatus, PrivacyKey, PrivacyRule, PrivacySettings } from "@nawah/contracts"
import { iso, t } from "../../i18n.ts"
import { callOff, hold } from "../../session/held.ts"
import type { Session } from "../../session/session.ts"

/** Every contact: the server gives 100 at a time. The first ones show at once, the rest join them. */
export const loadContactsList = async (session: Session) => {
  const LIMIT = 100
  const have: Array<PersonWithStatus> = []
  for (;;) {
    const page = await session.call("contacts.list", { offset: have.length, limit: LIMIT })
    have.push(...page)
    const done = page.length < LIMIT
    // What I had stays until all of it came: a list that is open doesn't shrink under the finger.
    if (done || have.length > session.getState().store.contacts.length)
      session.update((s) => loadContacts(s, have, true))
    if (done) return
  }
}

/** Everyone I blocked: the server gives 100 at a time. */
export const loadBlockedList = async (session: Session) => {
  const people: Array<PersonWithStatus> = []
  for (;;) {
    const page = await session.call("blocks.list", { offset: people.length, limit: PAGE })
    people.push(...page)
    if (page.length < PAGE) return session.update((s) => loadBlocked(s, people, true))
  }
}
const PAGE = 100

export const loadPrivacy = (session: Session) =>
  session.call("privacy.get", {}).then((settings) => session.update((s) => setPrivacy(s, settings)))

/** Into my Contacts; under the name I had for them, or (`name`) another. Taking them out may still wait behind its Undo. */
export const addContact = async (session: Session, personId: string, name?: string | null) => {
  await callOff(`contact:${personId}`)
  const person = await session.call("contacts.add", {
    personId: personId as never,
    ...(name === undefined ? {} : { name }),
  })
  session.update((s) => setContact(s, person))
  return person
}

/** Out of them at once; the server hears of it when Undo can't be pressed any more. */
export const takeOut = (session: Session, person: Person) => {
  let was: PersonWithStatus | null = null
  hold(session, {
    key: `contact:${person.id}`,
    text: t("con.removed", { name: iso(shownName(person)) }),
    hide: (s) => {
      if (!isContact(s, person.id)) return s
      const now = personById(s, person.id)
      if (was === null || now?.person.contact) was = now
      return dropContact(s, person.id)
    },
    show: (s) => (was ? setContact(s, was) : s),
    send: () => session.call("contacts.remove", { personId: person.id }),
  })
}

/** Adds (`adding`) or renames a contact; `name` null keeps the name they gave themselves. */
export const saveContact = (session: Session, personId: string, name: string | null, adding: boolean) =>
  adding
    ? addContact(session, personId, name)
    : session
        .call("contacts.rename", { personId: personId as never, name })
        .then((person) => session.update((s) => setContact(s, person)))

export const addContacts = (session: Session, ids: ReadonlyArray<string>) =>
  Promise.all(ids.map((personId) => addContact(session, personId)))

export const block = (session: Session, ids: ReadonlyArray<string>) =>
  Promise.all(ids.map((personId) => session.call("blocks.add", { personId: personId as never }))).then(() =>
    loadBlockedList(session),
  )

export const unblock = (session: Session, personId: string) =>
  session
    .call("blocks.remove", { personId: personId as never })
    .then(() => session.update((s) => removeBlocked(s, personId)))

/** Shows `next` at once; the server's answer after, or what was there before when it didn't save. */
const optimistic = (session: Session, next: PrivacySettings, call: () => Promise<PrivacySettings>) => {
  const before = session.getState().store.privacy
  session.update((s) => setPrivacy(s, next))
  return call().then(
    (settings) => session.update((s) => setPrivacy(s, settings)),
    (e: Error) => {
      session.update((s) => setPrivacy(s, before))
      throw e
    },
  )
}

export const saveRule = (session: Session, key: PrivacyKey, rule: PrivacyRule) =>
  optimistic(session, { ...session.getState().store.privacy, [key]: rule }, () =>
    session.call("privacy.set", { key, rule }),
  )

export const updateRule = (session: Session, key: PrivacyKey, f: (rule: PrivacyRule) => PrivacyRule) =>
  saveRule(session, key, f(privacyRule(session.getState().store, key)))

export const setReadReceipts = (session: Session, on: boolean) =>
  optimistic(session, { ...session.getState().store.privacy, readReceipts: on }, () =>
    session.call("privacy.setReadReceipts", { on }),
  )
