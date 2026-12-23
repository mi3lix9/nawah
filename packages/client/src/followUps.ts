// Asking a Bot privately (specs/bot-summaries/SPEC.md §1): the private box, questions on their way, and what closes the
// box. All of it lives in the session's store, never in the app's own UI state: it is one account's private words, and
// has to go when that account signs out.
import { botOwnerId } from "./select.ts"
import type { PrivateMessage } from "@nawah/contracts"
import type { SessionCall } from "./NawahClient.ts"
import type { AskedBot, FollowUps, PendingAsk, Store } from "./store.ts"
import {
  askProblem,
  privateMessagesOf,
  removePrivateMessage,
  upsertPrivateMessage,
  withFollowUps as withState,
} from "./summaries.ts"

export const askedBot = (m: PrivateMessage): AskedBot => ({
  conversationId: m.conversationId,
  botId: m.botId,
  botName: m.botName,
  ownerId: m.ownerId,
  ownerName: m.ownerName,
})

/** The Bot runs on someone else's computer: they can see what I ask it. */
export const seenByOwner = (store: Store, bot: AskedBot): boolean =>
  (bot.ownerId || botOwnerId(store, bot.botId)) !== (store.me?.person.id as string | undefined)

// ---- the private box -------------------------------------------------------------------------------------------

/** The message box becomes a private question to `bot`; not when that Bot can't be asked there. */
export const openAskBox = (store: Store, bot: AskedBot): Store =>
  askProblem(store, bot) === null ? withState(store, { box: bot, closed: null }) : store

export const closeAskBox = (store: Store): Store => (store.followUps.box ? withState(store, { box: null }) : store)

/** I went to `conversationId`: a box belongs to the conversation it was opened in. */
export const leaveAskBox = (store: Store, conversationId: string): Store => {
  const { box, closed } = store.followUps
  const gone = (b: AskedBot | undefined) => b !== undefined && b.conversationId !== conversationId
  return gone(box ?? undefined) || gone(closed?.bot)
    ? withState(store, {
        box: gone(box ?? undefined) ? null : box,
        closed: gone(closed?.bot) ? null : closed,
      })
    : store
}

/** The line about why the box closed was read. */
export const dismissAskClosed = (store: Store): Store => withState(store, { closed: null })

export const askDraft = (store: Store, conversationId: string): string => store.followUps.drafts[conversationId] ?? ""

export const withAskDraft = (store: Store, conversationId: string, text: string): Store => {
  if (askDraft(store, conversationId) === text) return store
  const { [conversationId]: _, ...rest } = store.followUps.drafts
  return withState(store, { drafts: text === "" ? rest : { ...rest, [conversationId]: text } })
}

export const pendingAsksIn = (store: Store, conversationId: string): ReadonlyArray<PendingAsk> =>
  store.followUps.pending.filter((a) => a.bot.conversationId === conversationId)

// ---- asking ------------------------------------------------------------------------------------------------------

const withPending = (store: Store, key: string, next: PendingAsk | null): Store =>
  withState(store, {
    pending: store.followUps.pending.flatMap((a) => (a.key !== key ? [a] : next ? [next] : [])),
  })

export interface FollowUpDeps {
  readonly call: SessionCall
  readonly read: () => Store
  readonly update: (f: (store: Store) => Store) => void
  /** Which follow-up was my first to a Bot, kept on the device: that one says who runs the Bot. */
  readonly firsts: { readonly get: (key: string) => string | null; readonly set: (key: string, id: string) => void }
}

const random = () => Math.random().toString(36).slice(2, 12)
/** Unique among all my questions, whatever device asked them. */
const newKey = () => `ask-${Date.now().toString(36)}-${random()}${random()}`

export const makeFollowUps = ({ call, read, update, firsts }: FollowUpDeps) => {
  /** By person and Bot: another account on this device has its own first ones. */
  const firstKey = (botId: string) => {
    const me = read().me?.person.id
    return me ? `${me}.${botId}` : null
  }
  const first = (botId: string) => {
    const key = firstKey(botId)
    return key && firsts.get(key)
  }

  const waiting = (key: string) => read().followUps.pending.find((a) => a.key === key)

  const post = (a: PendingAsk) =>
    call("privateMessages.ask", {
      conversationId: a.bot.conversationId as never,
      botId: a.bot.botId as never,
      clientId: a.key,
      text: a.text,
    }).then(
      (m) => {
        // ✕ while it was on its way: it is closed on the server too, and its answer never shows.
        if (!waiting(a.key)) {
          update((s) => removePrivateMessage(s, m.conversationId, m.id))
          return call("privateMessages.close", { id: m.id }).then(
            () => {},
            // It is still there: say so by showing it, with its own ✕.
            (e: { _tag?: string }) => {
              if (e._tag !== "NotFound") update((s) => upsertPrivateMessage(s, m))
            },
          )
        }
        const key = firstKey(m.botId)
        const known = first(m.botId)
        if (key && (known === null || known === a.replaces)) firsts.set(key, m.id)
        update((s) => {
          const next = withPending(s, a.key, null)
          // Its live event may have come first, already with the answer.
          return privateMessagesOf(next, m.conversationId).some((x) => x.id === m.id)
            ? next
            : upsertPrivateMessage(next, m)
        })
      },
      // Conflict: I closed it meanwhile, on another device say.
      (e: Error & { _tag?: string }) =>
        update((s) => withPending(s, a.key, e._tag === "Conflict" ? null : { ...a, error: e.message })),
    )

  const ask = (bot: AskedBot, text: string, replaces: string | null = null) => {
    const a: PendingAsk = { key: newKey(), bot, text, error: null, replaces }
    update((s) => withState(s, { pending: [...s.followUps.pending, a] }))
    void post(a)
    return a.key
  }

  /** ✕: gone at once, and back when the server didn't take it (`failed` says why). */
  const close = (m: PrivateMessage, failed: (message: string) => void) => {
    update((s) => removePrivateMessage(s, m.conversationId, m.id))
    void call("privateMessages.close", { id: m.id }).catch((e: Error & { _tag?: string }) => {
      if (e._tag === "NotFound") return
      update((s) => upsertPrivateMessage(s, m))
      failed(e.message)
    })
  }

  return {
    /** My first follow-up to a Bot (its id); null: none from this device. */
    first,
    /** Asks privately; it shows at once as waiting, and one that couldn't be sent stays with its reason. Its key. */
    ask,
    /** Sends one that failed again. */
    retry: (key: string) => {
      const a = waiting(key)
      if (!a || a.error === null || askProblem(read(), a.bot)) return
      update((s) => withPending(s, key, { ...a, error: null }))
      void post({ ...a, error: null })
    },
    /** ✕ on one that has no answer from the server yet. */
    cancel: (key: string) => update((s) => withPending(s, key, null)),
    close,
    /** The Bot couldn't answer `m`: the same question again in its place. Its key; null when it can't be asked now. */
    again: (m: PrivateMessage, failed: (message: string) => void) => {
      if (m.content._tag !== "answer" || askProblem(read(), askedBot(m))) return null
      close(m, failed)
      return ask(askedBot(m), m.content.question, m.id)
    },
  }
}
export type { AskedBot, FollowUps, PendingAsk }
export type FollowUpActions = ReturnType<typeof makeFollowUps>
