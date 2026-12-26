// Port of MessageList (apps/web/src/features/conversation/view.ts): the rows of a conversation or a thread, with the
// "N new messages" divider. MessageRow draws each message with its unread divider and its grouping.
import { deletedGone, pendingSummary, type Store } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import type { ReactNode } from "react"
import { useUi } from "../../app/ui.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { pendingIn, retrySend } from "./composer/send.ts"
import { useMessageActions } from "./message/actions.ts"
import { PendingRow, TypingRow } from "./message/parts.tsx"
import { MessageRow } from "./MessageRow.tsx"
import { waitingRow } from "../bot/turn/Waiting.tsx"

export interface Row {
  readonly key: string
  readonly node: ReactNode
  /** A message's time: the Scroller floats its day at the top while the list scrolls. */
  readonly at?: number
  /** The "N new messages" divider is this row, or leads it. */
  readonly unread?: boolean
}

/** What a list shows: no Bot steps (they fold inside their reply), no deleted-and-gone rows. */
export const shownMessages = (store: Store, list: ReadonlyArray<ChatMessage>) =>
  list.filter((m) => m.kind !== "bot-step" && !deletedGone(m))

export const messageRows = (
  store: Store,
  list: ReadonlyArray<ChatMessage>,
  o: {
    readonly conversationId: string
    readonly context: "main" | "thread"
    readonly unread?: { readonly messageId: string; readonly count: number } | null
    /** What's shown just above the list (a thread's root): the first row's `previous`. */
    readonly after?: ChatMessage
    /** messageId → rows right above that message, its unread divider among them (what only I see). They end its run. */
    readonly above?: ReadonlyMap<string, ReadonlyArray<Row>>
  },
): Array<Row> =>
  shownMessages(store, list).flatMap((m, i, shown) => {
    const above = o.above?.get(m.id) ?? null
    const after = shown[i + 1] ?? null
    const next = after && o.above?.has(after.id) ? null : after
    const unread = o.unread?.messageId === m.id && !above ? o.unread.count : null
    const row: Row = {
      key: m.id,
      at: m.createdAt,
      ...(unread === null ? {} : { unread: true }),
      node: (
        <MessageRow
          message={m}
          conversationId={o.conversationId}
          context={o.context}
          previous={above ? null : (shown[i - 1] ?? (i === 0 ? o.after : undefined) ?? null)}
          // The row above an unread divider ends its run.
          next={next}
          unread={unread}
        />
      ),
    }
    return above ? [...above, row] : [row]
  })

/** The rows under the messages: my sends on their way, then who is typing (`where`: the conversation or root id). */
export const useTailRows = (conversationId: string, threadRootId: string | null): Array<Row> => {
  const session = useSession()
  const { store } = useSessionState()
  const pending = useUi((u) => u.pending)
  const act = useMessageActions()
  const toast = useToast()
  const where = threadRootId ?? conversationId
  const list = threadRootId === null ? store.messages[conversationId] : store.threads[threadRootId]
  const root = threadRootId === null ? undefined : store.messages[conversationId]?.find((m) => m.id === threadRootId)
  const waits = waitingRow(store, conversationId, [...(root ? [root] : []), ...(list ?? [])])
  return [
    ...pendingIn(pending, conversationId, threadRootId).map((p) => ({
      key: `pending-${p.clientId}`,
      node: (
        <PendingRow
          store={store}
          body={p.body}
          stickers={p.stickers}
          replyToId={p.replyToId}
          inThread={threadRootId !== null}
          failed={p.failed}
          files={p.files}
          progress={p.progress}
          summary={pendingSummary(p)}
          onRetry={() => retrySend(session, p.clientId, toast)}
          act={act}
        />
      ),
    })),
    ...(waits ? [waits] : []),
    ...(store.typing[where] ? [{ key: "typing", node: <TypingRow store={store} where={where} /> }] : []),
  ]
}
