// When to ask before a Bot gets what I write, and what goes on once I answered (specs/bot-consent/SPEC.md §1). What to ask
// is worked out in @nawah/client (consent.ts); the server refuses whatever slips by.
import { askFor, type ConsentAsk, namedGuests, setConsent } from "@nawah/client"
import { openSheet } from "../../app/ui.ts"
import type { Session } from "../../session/session.ts"

/** What to do after Allow: send what was held. Kept beside the sheet, which holds only what it shows. */
let after: (() => void) | null = null

export const openConsent = (conversationId: string, ask: ConsentAsk, then: (() => void) | null = null) => {
  after = then
  openSheet({ _tag: "BotConsent", conversationId, ask })
}

/** These words would reach a Bot I haven't allowed: asks, and answers true. `then` sends them once I allow it. */
export const holds = (
  session: Session,
  conversationId: string,
  bodies: ReadonlyArray<string>,
  then: () => void,
): boolean => {
  const ask = askFor(session.getState().store, conversationId, bodies)
  if (ask === null) return false
  openConsent(conversationId, ask, then)
  return true
}

/**
 * The server refused it: my answers here are older than what changed there (another company, another device), or the Bot
 * is a guest this app didn't know. Loads both again and asks.
 */
export const askRefused = async (session: Session, conversationId: string, body: string, then: () => void) => {
  const [consents, view] = await Promise.all([
    session.call("consents.list", {}),
    session.call("conversations.get", { conversationId: conversationId as never }),
  ])
  session.update((s) => ({ ...s, consents, conversations: { ...s.conversations, [conversationId]: view } }))
  const { store } = session.getState()
  const guests = await session.run((call) => namedGuests(call, store, conversationId, [body]))
  const ask = askFor(session.getState().store, conversationId, [body], guests)
  if (ask) openConsent(conversationId, ask, then)
}

/** Saves my answer; after Allow what was held goes on. */
export const answer = async (session: Session, ask: ConsentAsk, allow: boolean): Promise<void> => {
  session.update(await session.run((call) => setConsent(call, ask, allow)))
  const then = after
  after = null
  openSheet(null)
  if (allow) then?.()
}
