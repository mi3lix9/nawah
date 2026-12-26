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
import type { PersonWithStatus, PrivacyKey, PrivacyRule, PrivacySettings } from "@nawah/contracts"
import type { Session } from "../../session/session.ts"

export const loadContactsList = (session: Session) =>
  session
    .call("contacts.list", { offset: 0, limit: 100 })
    .then((people) => session.update((s) => loadContacts(s, people, true)))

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
