// Going to a message by what is known of it: opens its Thread, or loads older messages until it is there. What can't be
// reached says why.
import type { Message } from "@nawah/contracts"
import { openThread } from "../../app/nav.ts"
import { getUi, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import type { Session } from "../../session/session.ts"
import { toasts } from "../../ui/toasts.ts"
import { isBotThreads } from "../bot/mode.ts"
import { findRoot, loadRepliesUntil } from "../thread/load.ts"
import { loadUntil, type Reached } from "./pages.ts"
import { revealFirst, revealMessage, type Where } from "./reveal.ts"

interface Target {
  readonly id: string
  readonly conversationId: string
  readonly seq: number
  readonly threadRootId: string | null
}

const go = async (messageId: string, pane: Where, load: () => Promise<Reached>) => {
  try {
    const reached = await load()
    if (reached === "here" && (await revealMessage(messageId, pane)) !== false) return
    toasts.show(t(reached === "far" ? "sum.tooOld" : "sum.gone"))
  } catch {
    toasts.show(t("talk.jumpFailed"))
  }
}

/** Goes to a message of the conversation or Thread that is open, or is just opening. */
export const showMessage = (session: Session, m: Target): Promise<void> => {
  const is = (x: Message) => x.seq <= m.seq
  const { threadRootId } = m
  return threadRootId === null
    ? go(m.id, "main", () => loadUntil(session, m.conversationId, is))
    : go(m.id, "thread", () => loadRepliesUntil(session, threadRootId, is))
}

export const jumpToMessage = (session: Session, m: Target): Promise<void> => {
  const { threadRootId } = m
  if (threadRootId !== null && getUi().threadRootId !== threadRootId) {
    // A Bot chat's Thread is its page, not beside it.
    if (isBotThreads(session.getState().store, m.conversationId))
      setUi({ threadRootId, threadRename: null, botDrawer: false })
    else openThread(threadRootId)
  }
  return showMessage(session, m)
}

/** Goes to a quoted message, of which only the id is known. */
export const jumpToQuoted = async (
  session: Session,
  messageId: string,
  conversationId: string,
  pane: Where,
): Promise<void> => {
  const is = (m: Message) => m.id === messageId
  const rootId = pane === "thread" ? getUi().threadRootId : null
  if (rootId === null) return go(messageId, pane, () => loadUntil(session, conversationId, is))
  const root = messageId === rootId ? findRoot(session.getState().store, rootId) : undefined
  // In a Bot chat it is the page's first row.
  if (root && !isBotThreads(session.getState().store, root.conversationId)) return revealFirst()
  return go(messageId, "thread", async () => (root ? "here" : loadRepliesUntil(session, rootId, is)))
}
