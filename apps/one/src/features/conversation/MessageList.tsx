// The rows of a conversation or a Thread: its days, the "N new messages" line, the messages, then my sends on their way
// and who is typing.
import { pendingSummary, typingIn } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import type { ReactNode } from "react"
import { useUi } from "../../app/ui.ts"
import { StoreGate } from "../../session/gate.tsx"
import { useSessionState } from "../../session/provider.tsx"
import { waitedRow, waitingRow } from "../bot/turn/Waiting.tsx"
import { sameForMessage } from "../../session/rowParts.ts"
import { pendingIn, sentAs } from "./composer/send.ts"
import { DayLine, UnreadLine } from "./message/lines.tsx"
import { PendingMessage } from "./message/PendingMessage.tsx"
import { TypingLine } from "./message/TypingLine.tsx"
import { MessageRow, runs } from "./MessageRow.tsx"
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
  /** A Bot is still writing it. */
  readonly writing?: boolean
  /** It changes its shape in one step, and says so itself (./glide.ts): the list has no movement of its own for it. */
  readonly shapes?: boolean
}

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
      key: (m.kind === "bot-reply" && p.previous && waitedRow(p.previous.id)) || (sentAs(m.id) ?? m.id),
      id: m.id,
      seq: m.seq,
      ref: m.ref,
      at: m.createdAt,
      fresh: p.fresh,
      writing: m.streaming,
      shapes: m.kind === "approval",
      // Made only for the rows on screen.
      get node() {
        return (
          <StoreGate of={m} same={sameForMessage}>
            <MessageRow
              message={m}
              conversationId={o.conversationId}
              context={o.context}
              previous={p.previous}
              next={p.next}
              newest={p.newest}
            />
          </StoreGate>
        )
      },
    }
  })

/** The rows under the messages, whose last is `newest`: my sends on their way, what a Bot does about the last one, then who is
 *  typing. */
export const useTailRows = (
  conversationId: string,
  threadRootId: string | null,
  newest?: ChatMessage | undefined,
): Array<Row> => {
  const { store } = useSessionState()
  const pending = useUi((u) => u.pending)
  const where = threadRootId ?? conversationId
  const mine = pendingIn(pending, conversationId, threadRootId)
  const me = store.me?.person.id
  const goesOn =
    me !== undefined &&
    newest !== undefined &&
    runs(newest, { authorId: me as never, createdAt: Date.now(), kind: "text" })
  const list = threadRootId === null ? store.messages[conversationId] : store.threads[threadRootId]
  const root = threadRootId === null ? undefined : store.messages[conversationId]?.find((m) => m.id === threadRootId)
  const waits = waitingRow(store, conversationId, [...(root ? [root] : []), ...(list ?? [])])
  return [
    ...mine.map((p, i) => ({
      key: `pending-${p.clientId}`,
      node: (
        <PendingMessage p={p} summary={pendingSummary(p)} first={i === 0 && !goesOn} last={i === mine.length - 1} />
      ),
    })),
    ...(waits ? [waits] : []),
    ...(typingIn(store, where).length > 0 ? [{ key: "typing", node: <TypingLine where={where} /> }] : []),
  ]
}

/** How many messages I have sent here since the app started: the list goes to each new one. */
export const useSentCount = (conversationId: string, threadRootId: string | null) =>
  useUi((u) => u.sentCounts[threadRootId ?? conversationId] ?? 0)
