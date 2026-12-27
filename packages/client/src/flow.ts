// One flow of messages (a chat's main flow, or a Thread) read once: a Bot's steps by turn, its Approvals, what is said
// last and which turns run. A flow's list is a new one after every change, so what was read is kept with the list.
import type { Message } from "@nawah/contracts"
import type { Store } from "./store.ts"

export type Running = Message & { readonly botTurnId: NonNullable<Message["botTurnId"]> }

export interface FlowIndex {
  readonly steps: ReadonlyMap<string, ReadonlyArray<Message>>
  /** Old data: steps that name no turn. */
  readonly loose: ReadonlyArray<Message>
  readonly approvals: ReadonlyArray<Message>
  /** The last message that isn't a step or deleted. */
  readonly latest: string | null
  /** Replies still being written, oldest first (Stop needs their turn). */
  readonly running: ReadonlyArray<Running>
}

const read = (list: ReadonlyArray<Message>): FlowIndex => {
  const steps = new Map<string, Array<Message>>()
  const loose: Array<Message> = []
  const approvals: Array<Message> = []
  const running: Array<Running> = []
  let latest: string | null = null
  for (const m of list) {
    const kind = m.kind
    if (kind === "bot-step") {
      const turn = m.botTurnId ? steps.get(m.botTurnId) : loose
      if (turn) turn.push(m)
      else steps.set(m.botTurnId!, [m])
      continue
    }
    if (kind === "approval") approvals.push(m)
    if (kind === "bot-reply" && m.streaming && m.botTurnId) running.push(m as Running)
    if (m.deletedAt === null) latest = m.id
  }
  return { steps, loose, approvals, latest, running }
}

const kept = new WeakMap<ReadonlyArray<Message>, FlowIndex>()
export const flowIndex = (list: ReadonlyArray<Message>): FlowIndex => {
  const had = kept.get(list)
  if (had) return had
  const next = read(list)
  kept.set(list, next)
  return next
}

const NONE: ReadonlyArray<Message> = []

/** The turn that Stop ends; `threadId` names its Thread when that isn't the open one. */
export interface ToStop {
  readonly turnId: Running["botTurnId"]
  readonly threadId: string | null
}

/**
 * The turn a Bot runs in this chat: the open flow's first, else the newest in any other of its flows (it works in
 * another Thread, or started by itself). `open`: the open Thread, "main" in one chat, null on the start screen.
 */
export const turnToStop = (
  store: Store,
  conversationId: string,
  botId: string,
  open: string | "main" | null,
): ToStop | null => {
  const main = store.messages[conversationId] ?? NONE
  const of = (list: ReadonlyArray<Message>) => flowIndex(list).running.filter((m) => m.authorId === botId)
  const roots = of(main)
  const here =
    open === null
      ? undefined
      : open === "main"
        ? roots.at(-1)
        : (of(store.threads[open] ?? NONE).at(-1) ?? roots.find((m) => m.id === open))
  if (here) return { turnId: here.botTurnId, threadId: null }
  const all = [...roots, ...Object.values(store.threads).flatMap(of)].filter((m) => m.conversationId === conversationId)
  const newest = all.reduce<Running | null>((a, b) => (a !== null && a.createdAt > b.createdAt ? a : b), null)
  return newest ? { turnId: newest.botTurnId, threadId: newest.threadRootId ?? newest.id } : null
}
