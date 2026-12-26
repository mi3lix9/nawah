// Contacts, privacy and blocking calls (web apps/web/src/app/commands.ts): none of them push live events, so each
// answer is applied to the store here. Errors come back as rejected promises with the server's words.
import {
  dropContact,
  loadBlocked,
  loadContacts,
  privacyRule,
  removeBlocked,
  setContact,
  setPrivacy,
} from "@nawah/client"
import type { PersonWithStatus, PrivacyKey, PrivacyRule } from "@nawah/contracts"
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

export const loadBlockedList = (session: Session) =>
  session
    .call("blocks.list", { offset: 0, limit: 100 })
    .then((people) => session.update((s) => loadBlocked(s, people, true)))

export const loadPrivacy = (session: Session) =>
  session.call("privacy.get", {}).then((settings) => session.update((s) => setPrivacy(s, settings)))

/** Adds (`adding`) or renames a contact; `name` null keeps the name they gave themselves. */
export const saveContact = (session: Session, personId: string, name: string | null, adding: boolean) =>
  (adding
    ? session.call("contacts.add", { personId: personId as never, name })
    : session.call("contacts.rename", { personId: personId as never, name })
  ).then((person) => session.update((s) => setContact(s, person)))

export const addContacts = (session: Session, ids: ReadonlyArray<string>) =>
  Promise.all(ids.map((personId) => session.call("contacts.add", { personId: personId as never }))).then((people) =>
    session.update((s) => people.reduce(setContact, s)),
  )

export const removeContact = (session: Session, personId: string) =>
  session
    .call("contacts.remove", { personId: personId as never })
    .then(() => session.update((s) => dropContact(s, personId)))

export const block = (session: Session, ids: ReadonlyArray<string>) =>
  Promise.all(ids.map((personId) => session.call("blocks.add", { personId: personId as never })))
    .then(() => session.call("blocks.list", { offset: 0, limit: 100 }))
    .then((people) => session.update((s) => loadBlocked(s, people, true)))

export const unblock = (session: Session, personId: string) =>
  session
    .call("blocks.remove", { personId: personId as never })
    .then(() => session.update((s) => removeBlocked(s, personId)))

/** Saves one rule; the store shows it at once and takes the server's answer after. */
export const saveRule = (session: Session, key: PrivacyKey, rule: PrivacyRule) => {
  session.update((s) => setPrivacy(s, { ...s.privacy, [key]: rule }))
  return session.call("privacy.set", { key, rule }).then((settings) => session.update((s) => setPrivacy(s, settings)))
}

export const updateRule = (session: Session, key: PrivacyKey, f: (rule: PrivacyRule) => PrivacyRule) =>
  saveRule(session, key, f(privacyRule(session.getState().store, key)))

export const setReadReceipts = (session: Session, on: boolean) => {
  session.update((s) => setPrivacy(s, { ...s.privacy, readReceipts: on }))
  return session
    .call("privacy.setReadReceipts", { on })
    .then((settings) => session.update((s) => setPrivacy(s, settings)))
}
