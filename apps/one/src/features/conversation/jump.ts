// Going to a message by what is known of it: opens its Thread, or loads older messages until it is there.
import { openThread } from "../../app/nav.ts"
import { getUi, setUi } from "../../app/ui.ts"
import type { Session } from "../../session/session.ts"
import { isBotThreads } from "../bot/mode.ts"
import { loadUntil } from "./load.ts"
import { revealMessage, type Where } from "./reveal.ts"

export const jumpToMessage = (
  session: Session,
  m: {
    readonly id: string
    readonly conversationId: string
    readonly seq: number
    readonly threadRootId: string | null
  },
) => {
  if (m.threadRootId === null)
    return void loadUntil(session, m.conversationId, (first) => first.seq <= m.seq).then(() =>
      revealMessage(m.id, "main"),
    )
  // A Bot chat's Thread is its page, not beside it.
  const page = isBotThreads(session.getState().store, m.conversationId)
  if (getUi().threadRootId !== m.threadRootId) {
    if (page) setUi({ threadRootId: m.threadRootId, threadRename: null, botDrawer: false })
    else openThread(m.threadRootId)
  }
  void revealMessage(m.id, "thread")
}

/** Goes to a quoted message, of which only the id is known. A Thread's replies are all there. */
export const jumpToQuoted = (session: Session, messageId: string, conversationId: string, pane: Where) =>
  void (pane === "thread"
    ? Promise.resolve()
    : loadUntil(
        session,
        conversationId,
        () => session.getState().store.messages[conversationId]?.some((m) => m.id === messageId) ?? false,
      )
  ).then(() => revealMessage(messageId, pane))
