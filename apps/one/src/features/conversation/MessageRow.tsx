// Port of the message parts of apps/web/src/features/conversation/view.ts, markdown.ts and features/bot/{view,page}.ts.
// Contract: one message (bubble, body, reactions, receipts, Bot steps/todos/approval, menus). Used by the conversation
// and thread screens. Placeholder until the messages agent fills it.
import type { Message } from "@nawah/contracts"
import { Placeholder } from "../../app/Placeholder.tsx"

export interface MessageRowProps {
  readonly message: Message
  readonly conversationId: string
  /** "main": the conversation's flow (shows the replies row); "thread": inside a thread; "root": a thread's root. */
  readonly context: "main" | "thread" | "root"
  /** The previous message in the list, for grouping (same sender within a few minutes) and day dividers. */
  readonly previous: Message | null
}

export const MessageRow = (p: MessageRowProps) => (
  <Placeholder name="MessageRow" props={{ id: p.message.id, context: p.context }} />
)
