// The store the screens draw from. A Bot's reply comes a few words at a time, and each time the message in the store is
// another one; nothing else on screen changes with it. So while a reply is only growing, screens keep the state they
// have, and the message itself follows its own words (`useLiveMessage`).
import type { Message } from "@nawah/contracts"
import type { Session, SessionState } from "./session.ts"

type Bag = { readonly [key: string]: unknown }
/** A list or a plain object. What a Set or a Map holds can't be seen by its keys, so another one is a change. */
const isBag = (x: unknown): x is Bag =>
  Array.isArray(x) || (typeof x === "object" && x !== null && Object.getPrototypeOf(x) === Object.prototype)

/**
 * Nothing changed but the words of messages still being written. Such a change copies what holds the message (the state,
 * the store, one of its parts, a list or row in that) and nothing deeper: a Group loaded again is a change even when it
 * says the same, since a page may wait for it.
 */
export const onlyGrew = (a: unknown, b: unknown, copies = 4): boolean => {
  if (Object.is(a, b)) return true
  if (!isBag(a) || !isBag(b)) return false
  if (a["streaming"] === true && b["streaming"] === true && a["id"] === b["id"]) return true
  if (copies === 0 || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(b)
  return keys.length === Object.keys(a).length && keys.every((k) => k in a && onlyGrew(a[k], b[k], copies - 1))
}

const seen = new WeakMap<Session, { live: SessionState; calm: SessionState }>()

export const calmState = (session: Session): SessionState => {
  const live = session.getState()
  const last = seen.get(session)
  if (last?.live === live) return last.calm
  const calm = last && onlyGrew(last.live, live) ? last.calm : live
  seen.set(session, { live, calm })
  return calm
}

/** `m` with the words it has by now. */
export const liveMessage = (session: Session, m: Message): Message => {
  if (!m.streaming) return m
  const { messages, threads } = session.getState().store
  const same = (x: Message) => x.id === m.id
  return messages[m.conversationId]?.findLast(same) ?? threads[m.threadRootId ?? m.id]?.findLast(same) ?? m
}
