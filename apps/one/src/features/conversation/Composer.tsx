// Port of apps/web/src/features/conversation/editor.ts (+ the composer parts of view.ts): the message composer with
// live Markdown, the mention picker, the emoji picker, reply/edit bars and send. Placeholder until the composer
// agent fills it.
import { Placeholder } from "../../app/Placeholder.tsx"

export interface ComposerProps {
  readonly conversationId: string
  /** A thread's root id when composing a reply in a thread; null for the conversation's main flow. */
  readonly threadRootId: string | null
}

export const Composer = (p: ComposerProps) => (
  <Placeholder name="Composer" props={{ conversationId: p.conversationId, threadRootId: p.threadRootId }} />
)
