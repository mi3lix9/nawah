// Contacts, privacy and blocking calls (web apps/web/src/app/commands.ts; One apps/one/src/features/privacy/actions.ts): none of them push live events, so each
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
import type { PrivacyKey, PrivacyRule } from "@nawah/contracts"
import type { Session } from "../../bridge/session.ts"

export const loadContactsList = (session: Session) =>
  session
    .call("contacts.list", { offset: 0, limit: 100 })
    .then((people) => session.update((s) => loadContacts(s, people, true)))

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
