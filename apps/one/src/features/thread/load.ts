// A Thread's first message and its replies, a page at a time. No view: jumps use it too.
import { joinsFlow, setThreadMuted, setThreadSubscribed, type Store, upsertMessage } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import type { Session } from "../../session/session.ts"
import { loadApprovals, pagesUntil, type Reached, withOlder } from "../conversation/pages.ts"

/** A root message by id, wherever it's loaded (a main flow or a threads list). */
export const findRoot = (store: Store, rootId: string): ChatMessage | undefined =>
  Object.values(store.messages)
    .flat()
    .find((m) => m.id === rootId) ??
  store.roots[rootId] ??
  Object.values(store.threadLists)
    .flat()
    .find((m) => m.id === rootId) ??
  // A channel post opened from the Feed.
  Object.values(store.feed)
    .flat()
    .find((m) => m.id === rootId)

/** Replies a page. */
export const REPLIES = 100

/** Loads a thread's root and its newest replies into the store. Live replies that arrived meanwhile stay, and older ones
 *  that reach this page: past a hole they would hide it. */
export const loadThread = (session: Session, rootId: string) =>
  session
    .call("threads.list", { rootMessageId: rootId as never, beforeSeq: null, limit: REPLIES })
    .then(({ root, replies, subscribed, mutedUntil }) => {
      session.update((s) => {
        const flow = s.messages[root.conversationId]
        const known = s.threads[root.id] ?? []
        const first = replies[0]
        const reaches = replies.length < REPLIES || known.some((m) => m.id === first?.id)
        const live = known.filter((m) => !replies.some((r) => r.id === m.id) && (reaches || m.seq > first!.seq))
        return setThreadMuted(
          setThreadSubscribed(
            {
              ...s,
              threads: { ...s.threads, [root.id]: live.reduce(upsertMessage, replies) },
              ...(flow === undefined
                ? {}
                : joinsFlow(flow, root)
                  ? { messages: { ...s.messages, [root.conversationId]: upsertMessage(flow, root) } }
                  : { roots: { ...s.roots, [root.id]: root } }),
            },
            root.id,
            subscribed,
          ),
          root.id,
          mutedUntil,
        )
      })
      loadApprovals(session, replies)
    })

const repliesBefore = (session: Session, rootId: string) => (beforeSeq: number) =>
  session
    .call("threads.list", { rootMessageId: rootId as never, beforeSeq, limit: REPLIES })
    .then(({ replies }) => replies)

const mergeReplies = (session: Session, rootId: string, older: ReadonlyArray<ChatMessage>) => {
  session.update((s) => ({ ...s, threads: { ...s.threads, [rootId]: withOlder(older, s.threads[rootId] ?? []) } }))
  loadApprovals(session, older)
}

/** An older page of a thread's replies; resolves to how many arrived (0: nothing older). */
export const loadOlderReplies = async (session: Session, rootId: string) => {
  const first = session.getState().store.threads[rootId]?.[0]
  if (!first) return 0
  const page = await repliesBefore(session, rootId)(first.seq)
  mergeReplies(session, rootId, page)
  return page.length
}

/** Loads a thread's replies back to the one that `is` it. Rejects when the server can't be reached. */
export const loadRepliesUntil = async (
  session: Session,
  rootId: string,
  is: (m: ChatMessage) => boolean,
): Promise<Reached> => {
  const now = () => session.getState().store.threads[rootId]
  if (now() === undefined) await loadThread(session, rootId)
  if (now()?.some(is)) return "here"
  const { older, reached } = await pagesUntil(now()?.[0]?.seq, is, repliesBefore(session, rootId))
  mergeReplies(session, rootId, older)
  return reached
}
