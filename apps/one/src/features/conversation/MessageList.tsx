// The rows of a conversation or a Thread: its days, the "N new messages" line, the messages, then my sends on their way
// and who is typing.
import { approvalClosed, deletedGone, pendingSummary, sameDay, sameId, type Store } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import type { ReactNode } from "react"
import { type Pending, useUi } from "../../app/ui.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { pendingIn, retrySend, sentAs } from "./composer/send.ts"
import { DayLine, UnreadLine } from "./message/lines.tsx"
import { PendingMessage } from "./message/PendingMessage.tsx"
import { TypingLine } from "./message/TypingLine.tsx"
import { MessageRow } from "./MessageRow.tsx"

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
  o: {
    readonly conversationId: string
    readonly context: "main" | "thread"
    readonly me: string | null
    readonly unread?: { readonly messageId: string; readonly count: number } | null
    /** Up to where I had read when I opened the chat. */
    readonly readSeq?: number
    /** What stands just above the list (a Thread's first message). */
    readonly after?: ChatMessage
    /** messageId → rows right above that message, its unread line among them (what only I see). They end its run. */
    readonly above?: ReadonlyMap<string, ReadonlyArray<Row>>
    readonly days?: boolean
  },
): Array<Row> => {
  const breaks = (i: number) => {
    const m = shown[i]
    const before = shown[i - 1] ?? (i === 0 ? o.after : undefined)
    if (!m || !before) return true
    return (
      !sameDay(before.createdAt, m.createdAt) || o.unread?.messageId === m.id || (o.above?.has(m.id) ?? false)
    )
  }
  return shown.flatMap((m, i) => {
    const before = shown[i - 1] ?? (i === 0 ? o.after : undefined)
    const rows: Array<Row> = []
    // Named after its first message: when an older page brings the day's start, this line goes and another one comes,
    // and the list never takes it for the row to hold still.
    if (o.days !== false && (!before || !sameDay(before.createdAt, m.createdAt)))
      rows.push({ key: `day-${m.id}`, day: true, at: m.createdAt, node: <DayLine at={m.createdAt} /> })
    const above = o.above?.get(m.id)
    if (above) rows.push(...above)
    else if (o.unread?.messageId === m.id)
      rows.push({ key: "unread", unread: true, node: <UnreadLine count={o.unread.count} /> })
    rows.push({
      key: sentAs(m.id) ?? m.id,
      id: m.id,
      seq: m.seq,
      ref: m.ref,
      at: m.createdAt,
      fresh: o.readSeq !== undefined && m.seq > o.readSeq && !sameId(m.authorId, o.me),
      // Made only for the rows on screen.
      get node() {
        return (
          <MessageRow
            message={m}
            conversationId={o.conversationId}
            context={o.context}
            previous={breaks(i) ? null : (before ?? null)}
            next={i + 1 < shown.length && !breaks(i + 1) ? shown[i + 1]! : null}
            newest={i === shown.length - 1}
          />
        )
      },
    })
    return rows
  })
}

const PendingRow = ({ p }: { p: Pending }) => {
  const session = useSession()
  const toast = useToast()
  return <PendingMessage p={p} summary={pendingSummary(p)} onRetry={() => retrySend(session, p.clientId, toast)} />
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
