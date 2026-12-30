// Asking before a Bot gets what I write, for views on any platform (specs/bot-consent/SPEC.md §1). The app works out what to
// ask from the Bots it sees and my answers; the server refuses what wasn't allowed (`bot-consent`), whatever the app does.
import { type AiCompany, type Bot, type Consent, type ConsentTarget, findMentionTokens } from "@nawah/contracts"
import { Effect } from "effect"
import type { StoreUpdate } from "./botAccess.ts"
import { apartName, tConsent } from "./consentWords.ts"
import { sameId } from "./live.ts"
import type { Call, ClientFailure } from "./NawahClient.ts"
import type { Store } from "./store.ts"

/** One question: these Bots, and the companies my text would go to. */
export interface ConsentAsk {
  readonly target: ConsentTarget
  readonly bots: ReadonlyArray<Bot>
  /** Keys of the companies to answer for. */
  readonly companies: ReadonlyArray<string>
  /** I allowed this Bot before, with another company. */
  readonly changed: boolean
  /** The Bot isn't a member where I write: it sees one message and what that replies to. */
  readonly guest: boolean
}

/** The company as a sentence says it; the Bot's owner reads that they choose it themselves. */
export const companyWords = (company: AiCompany | null, ownerName: string, mine = false): string =>
  company?.name
    ? apartName(company.name)
    : mine
      ? tConsent("ai.chosenByMe")
      : tConsent("ai.chosenBy", { owner: apartName(ownerName) })

const sameTarget = (a: ConsentTarget, b: ConsentTarget): boolean =>
  a._tag === "bot" ? b._tag === "bot" && a.botId === b.botId : b._tag === "group" && a.groupId === b.groupId

/** What I answered for a company there; undefined: nobody asked me. */
export const consentOf = (store: Store, target: ConsentTarget, company: string): boolean | undefined =>
  store.consents?.find((c) => c.company.key === company && sameTarget(c.target, target))?.allowed

/** Someone else's Bot, on a server that asks. */
const asks = (store: Store, bot: Bot): boolean =>
  store.consents !== null && bot.aiCompany !== null && !sameId(bot.ownerId, store.me?.person.id)

const keys = (bots: ReadonlyArray<Bot>) => [...new Set(bots.map((b) => b.aiCompany!.key))]

const ask = (
  store: Store,
  target: ConsentTarget,
  bots: ReadonlyArray<Bot>,
  companies: ReadonlyArray<string>,
  guest = false,
) => ({
  target,
  bots,
  companies,
  changed:
    target._tag === "bot" &&
    store.consents!.some((c) => c.allowed && sameTarget(c.target, target) && !companies.includes(c.company.key)),
  guest,
})

/** The Bots of a conversation that ask me, and whether they do it as a Group's. */
const botsIn = (store: Store, conversationId: string) => {
  const view = store.conversations[conversationId]
  const groupId = view?.conversation.kind === "room" ? view.conversation.groupId : null
  return { view, groupId, bots: (view?.members.bots ?? []).map((b) => b.bot).filter((b) => asks(store, b)) }
}

/**
 * What to ask before these words go there; null: nothing. `guests`: Bots that aren't members and may be mentioned.
 * In a Bot Chat everything goes to its Bot; elsewhere only a mention does.
 */
export const askFor = (
  store: Store,
  conversationId: string,
  bodies: ReadonlyArray<string>,
  guests: ReadonlyArray<Bot> = [],
): ConsentAsk | null => {
  const { view, groupId, bots } = botsIn(store, conversationId)
  if (!view || store.consents === null) return null
  const refused = (target: ConsentTarget, some: ReadonlyArray<Bot>) =>
    keys(some).filter((key) => consentOf(store, target, key) !== true)
  if (view.conversation.kind === "bot-chat") {
    const bot = bots.find((b) => sameId(b.id, view.conversation.botId ?? undefined))
    if (!bot) return null
    const target: ConsentTarget = { _tag: "bot", botId: bot.id }
    const left = refused(target, [bot])
    return left.length === 0 ? null : ask(store, target, [bot], left)
  }
  const named = new Set(bodies.flatMap((body) => findMentionTokens(body).map((m) => m.handle.toLowerCase())))
  const isNamed = (b: Bot) => named.has(b.handle.toLowerCase())
  if (groupId !== null) {
    const target: ConsentTarget = { _tag: "group", groupId }
    // All of the Group's Bots here in one question, so it is asked once.
    if (refused(target, bots.filter(isNamed)).length > 0) return ask(store, target, bots, refused(target, bots))
  }
  const alone = [...(groupId === null ? bots : []), ...guests.filter((b) => asks(store, b))].filter(isNamed)
  for (const bot of alone) {
    const target: ConsentTarget = { _tag: "bot", botId: bot.id }
    const left = refused(target, [bot])
    if (left.length > 0) return ask(store, target, [bot], left, !bots.includes(bot))
  }
  return null
}

/** The Group's question while I haven't answered it for every company here; null once I did, either way. */
export const groupAsk = (store: Store, conversationId: string): ConsentAsk | null => {
  const { groupId, bots } = botsIn(store, conversationId)
  if (groupId === null || bots.length === 0) return null
  const target: ConsentTarget = { _tag: "group", groupId }
  const open = keys(bots).filter((key) => consentOf(store, target, key) === undefined)
  return open.length === 0 ? null : ask(store, target, bots, open)
}

/** The same for a room, whatever I answered: from the notice under a message a Bot didn't read. */
export const askAgain = (store: Store, conversationId: string): ConsentAsk | null => {
  const { groupId, bots } = botsIn(store, conversationId)
  return groupId === null || bots.length === 0 ? null : ask(store, { _tag: "group", groupId }, bots, keys(bots))
}

export const withConsents = (store: Store, consents: ReadonlyArray<Consent>): Store => ({ ...store, consents })

export const setConsent = (
  call: Call,
  { target, companies }: Pick<ConsentAsk, "target" | "companies">,
  allow: boolean,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("consents.set", { target, companies, allow }),
    (all): StoreUpdate =>
      (s) =>
        withConsents(s, all),
  )

/** The Bots a draft names that aren't members here, asked of the server: it may let me call them as guests. */
export const namedGuests = (
  call: Call,
  store: Store,
  conversationId: string,
  bodies: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<Bot>, ClientFailure> => {
  const here = new Set(
    (store.conversations[conversationId]?.members.bots ?? []).map((b) => b.bot.handle.toLowerCase() as string),
  )
  const handles = [...new Set(bodies.flatMap((b) => findMentionTokens(b).map((m) => m.handle.toLowerCase())))].filter(
    (h) => !here.has(h),
  )
  return Effect.map(
    Effect.forEach(handles.slice(0, 5), (query) =>
      call("bots.guests", { conversationId: conversationId as never, query, limit: 5 }),
    ),
    (found) => found.flat().flatMap((b) => (handles.includes(b.bot.handle.toLowerCase()) ? [b.bot] : [])),
  )
}
