// The rows of a conversation or a Thread: its days, the "N new messages" line, the messages, then my sends on their way
// and who is typing.
import { approvalClosed, deletedGone, pendingSummary, type Store } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import type { ReactNode } from "react"
import { type Pending, useUi } from "../../app/ui.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { pendingIn, retrySend, sentAs } from "./composer/send.ts"
import { DayLine, UnreadLine } from "./message/lines.tsx"
import { PendingMessage } from "./message/PendingMessage.tsx"
import { TypingLine } from "./message/TypingLine.tsx"
import { MessageRow } from "./MessageRow.tsx"
import { type Places, placeRows } from "./placeRows.ts"

export interface Row {
  readonly key: string
  readonly node: ReactNode
  /** The message it is; a line between messages has none. */
  readonly id?: string
  readonly seq?: number
  /** What the message is about: an Approval's id. */
  readonly ref?: string | null
  /** A message's time, for the day that floats over the list. */
  readonly at?: number
  /** A day's own line. */
  readonly day?: boolean
  /** The "N new messages" line. */
  readonly unread?: boolean
  /** Somebody else's, and new since I opened the chat. */
  readonly fresh?: boolean
}

/** What a list shows: no closed approvals, no Bot steps (they fold under their reply), nothing deleted. */
export const shownMessages = (store: Store, list: ReadonlyArray<ChatMessage>, gone: ReadonlyArray<string>) =>
  list.filter((m) => !approvalClosed(store, m) && m.kind !== "bot-step" && !deletedGone(m) && !gone.includes(m.id))

export const messageRows = (
  shown: ReadonlyArray<ChatMessage>,
  o: Places<Row> & { readonly conversationId: string; readonly context: "main" | "thread" },
): Array<Row> =>
  placeRows(shown, o).map((p): Row => {
    if (p.kind === "above") return p.row
    if (p.kind === "day") return { key: p.key, day: true, at: p.at, node: <DayLine at={p.at} /> }
    if (p.kind === "unread") return { key: p.key, unread: true, node: <UnreadLine count={p.count} /> }
    const m = p.message
    return {
      key: sentAs(m.id) ?? m.id,
      id: m.id,
      seq: m.seq,
      ref: m.ref,
      at: m.createdAt,
      fresh: p.fresh,
      // Made only for the rows on screen.
      get node() {
        return (
          <MessageRow
            message={m}
            conversationId={o.conversationId}
            context={o.context}
            previous={p.previous}
            next={p.next}
            newest={p.newest}
          />
        )
      },
    }
  })

const PendingRow = ({ p }: { p: Pending }) => {
  const session = useSession()
  return <PendingMessage p={p} summary={pendingSummary(p)} onRetry={() => retrySend(session, p.clientId)} />
}

/** The rows under the messages: my sends on their way, then who is typing. */
export const useTailRows = (conversationId: string, threadRootId: string | null): Array<Row> => {
  const { store } = useSessionState()
  const pending = useUi((u) => u.pending)
  const where = threadRootId ?? conversationId
  return [
    ...pendingIn(pending, conversationId, threadRootId).map((p) => ({
      key: `pending-${p.clientId}`,
      node: <PendingRow p={p} />,
    })),
    ...(store.typing[where] ? [{ key: "typing", node: <TypingLine where={where} /> }] : []),
  ]
}

/** How many messages I have sent here since the app started: the list goes to each new one. */
export const useSentCount = (conversationId: string, threadRootId: string | null) =>
  useUi((u) => u.sentCounts[threadRootId ?? conversationId] ?? 0)
