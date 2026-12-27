// A conversation's messages, a page at a time. No view: jumps and Threads use it too.
import { type Store, unknownApprovals } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import type { Session } from "../../session/session.ts"

/** Messages a page. */
export const PAGE = 100

/** `page` before `list`. It ends where the list starts; a message in both is the list's, which is fresher. */
export const withOlder = (page: ReadonlyArray<ChatMessage>, list: ReadonlyArray<ChatMessage>) => [
  ...page.filter((m) => m.seq < (list[0]?.seq ?? Number.MAX_SAFE_INTEGER)),
  ...list,
]
const mergeOlder = (s: Store, conversationId: string, page: ReadonlyArray<ChatMessage>): Store => ({
  ...s,
  messages: { ...s.messages, [conversationId]: withOlder(page, s.messages[conversationId] ?? []) },
})

/** An older page before `beforeSeq`; resolves to how many arrived (0: nothing older). */
export const loadOlder = (session: Session, conversationId: string, beforeSeq: number) =>
  session
    .call("messages.list", { conversationId: conversationId as never, beforeSeq, limit: PAGE })
    .then((page) => (session.update((s) => mergeOlder(s, conversationId, page)), page.length))

/** Whether a message is loaded now; if not, whether it is gone or only further back than a jump goes. */
export type Reached = "here" | "gone" | "far"

/** The pages before `first`, until one of their messages `is` it (at most 100). */
export const pagesUntil = async (
  first: number | undefined,
  is: (m: ChatMessage) => boolean,
  load: (beforeSeq: number) => Promise<ReadonlyArray<ChatMessage>>,
): Promise<{ readonly older: ReadonlyArray<ChatMessage>; readonly reached: Reached }> => {
  let before = first ?? Number.MAX_SAFE_INTEGER
  let older: ReadonlyArray<ChatMessage> = []
  for (let i = 0; i < 100; i++) {
    const page = await load(before)
    if (page.length === 0) return { older, reached: "gone" }
    older = [...page, ...older]
    before = page[0]!.seq
    if (page.some(is)) return { older, reached: "here" }
  }
  return { older, reached: "far" }
}

/** Loads older messages until one of them `is` it. They go into the list together: a list of thousands is drawn once, not
 *  once a page. Rejects when the server can't be reached. */
export const loadUntil = async (
  session: Session,
  conversationId: string,
  is: (m: ChatMessage) => boolean,
): Promise<Reached> => {
  const list = session.getState().store.messages[conversationId] ?? []
  if (list.some(is)) return "here"
  const { older, reached } = await pagesUntil(list[0]?.seq, is, (beforeSeq) =>
    session.call("messages.list", { conversationId: conversationId as never, beforeSeq, limit: PAGE }),
  )
  session.update((s) => mergeOlder(s, conversationId, older))
  return reached
}

/** Approval cards of my Bots the store doesn't have: only the owner can read one. */
export const loadApprovals = (session: Session, messages: ReadonlyArray<ChatMessage>) => {
  const ids = unknownApprovals(session.getState().store, messages)
  if (ids.length === 0) return
  void Promise.all(ids.map((id) => session.call("approvals.get", { approvalId: id as never }).catch(() => null))).then(
    (found) =>
      session.update((s) => ({
        ...s,
        approvals: { ...Object.fromEntries(found.flatMap((a) => (a ? [[a.id, a]] : []))), ...s.approvals },
      })),
  )
}
