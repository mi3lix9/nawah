// What lives only on this phone while the app runs: unsent drafts and messages the server hasn't confirmed.
import { useSyncExternalStore } from "react"
import type { Pending } from "./logic.ts"

const listeners = new Set<() => void>()
let pending: ReadonlyArray<Pending> = []
const set = (next: ReadonlyArray<Pending>) => ((pending = next), listeners.forEach((l) => l()))
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

export const pendingStore = {
  add: (p: Pending) => set([...pending.filter((x) => x.clientId !== p.clientId), p]),
  remove: (clientId: string) => set(pending.filter((p) => p.clientId !== clientId)),
  setFailed: (clientId: string, failed: boolean) =>
    set(pending.map((p) => (p.clientId === clientId ? { ...p, failed } : p))),
  get: (clientId: string) => pending.find((p) => p.clientId === clientId),
}

/** Pending sends in one conversation's main flow (`threadRootId` null) or one thread. */
export const usePending = (conversationId: string | undefined, threadRootId: string | null) => {
  const all = useSyncExternalStore(subscribe, () => pending)
  return all.filter((p) => p.conversationId === conversationId && p.threadRootId === threadRootId)
}

/** Drafts by key (a conversation id, or `t:<rootId>`), kept while you move between screens. */
export const drafts = new Map<string, string>()
export const draftKey = (conversationId: string, threadRootId: string | null) =>
  threadRootId ? `t:${threadRootId}` : conversationId

/** Draft keys the full editor just sent from; the composer clears its reply target when shown again. */
export const sentFromEditor = new Set<string>()

let next = 0
/** An idempotency key for `messages.send`; a retry reuses it. */
export const newClientId = () => `m${Date.now().toString(36)}${(next++).toString(36)}`

/** Conversations whose composer should take focus when shown again ("New thread" from a thread). */
export const focusRequests = new Set<string>()
