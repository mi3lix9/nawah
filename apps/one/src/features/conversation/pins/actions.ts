// Pinned messages (SPEC decision 15): loading a flow's pins, pinning and unpinning, jumping to a pinned message.
import { pinFlowKey, withPins } from "@nawah/client"
import type { Message, PinnedMessage } from "@nawah/contracts"
import { useEffect } from "react"
import { back, closeSide, openSide, openThread, sideNow } from "../../../app/nav.ts"
import { getUi, openSheet, setUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import type { Session } from "../../../session/session.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { useToast } from "../../../ui/index.ts"
import { isBotThreads } from "../../bot/mode.ts"
import { loadUntil } from "../load.ts"
import { revealMessage } from "../reveal.ts"

const store =
  (session: Session, conversationId: string, threadRootId: string | null) => (pins: ReadonlyArray<PinnedMessage>) =>
    session.update((s) => withPins(s, conversationId, threadRootId, pins))

/** Loads a flow's pins once it's on screen; live messages keep them fresh after that (session.ts). */
export const usePins = (conversationId: string | null, threadRootId: string | null) => {
  const session = useSession()
  const { store: s } = useSessionState()
  const loaded = conversationId !== null && s.pins[pinFlowKey(conversationId, threadRootId)] !== undefined
  useEffect(() => {
    if (conversationId === null || loaded) return
    session
      .call("messages.pinned", { conversationId: conversationId as never, threadRootId: threadRootId as never })
      .then(store(session, conversationId, threadRootId), () => {})
  }, [session, conversationId, threadRootId, loaded])
}

/** Opens (or closes) a flow's Pinned list: in the side pane, or inside the open Thread when it is that Thread's. */
export const togglePins = (threadRootId: string | null) => {
  const side = sideNow()
  if (side?._tag === "pins") return closeSide()
  if (side?._tag !== "thread" || side.rootId !== threadRootId) return openSide({ _tag: "pins" })
  if (side.pins) back()
  else openSide({ ...side, pins: true })
}
/** Closes the Pinned list: a Thread's leads back to the Thread. */
export const closePins = () => back()

/**
 * Shows a pinned message: a thread's reply opens its thread, a main-flow message loads older pages until it's there;
 * then it scrolls into view and flashes, as a reply quote's jump and search do.
 */
export const jumpToMessage = (
  session: Session,
  m: {
    readonly id: string
    readonly conversationId: string
    readonly seq: number
    readonly threadRootId: string | null
  },
) => {
  const s = session.getState().store
  if (m.threadRootId !== null) {
    const botPage = isBotThreads(s, m.conversationId)
    if (getUi().threadRootId !== m.threadRootId) {
      if (botPage) setUi({ threadRootId: m.threadRootId, threadRename: null, botDrawer: false })
      else openThread(m.threadRootId)
    }
    void revealMessage(m.id, botPage ? "main" : "thread")
    return
  }
  const loaded = (s.messages[m.conversationId] ?? []).some((x) => x.id === m.id)
  void (loaded ? Promise.resolve() : loadUntil(session, m.conversationId, m.seq)).then(() =>
    revealMessage(m.id, "main"),
  )
}

export const usePinActions = () => {
  const session = useSession()
  const toast = useToast()
  const fail = (e: unknown) => toast(e instanceof Error ? e.message : t("common.error"))
  const call = (m: Message, pinned: boolean, forEveryone: boolean, notify: boolean) =>
    session
      .call("messages.pin", { messageId: m.id, pinned, forEveryone, notify })
      .then(store(session, m.conversationId, m.threadRootId))
  return {
    /** Pin asks first (the dialog's checkbox by chat type). */
    ask: (m: Message) => openSheet({ _tag: "PinMessage", messageId: m.id }),
    pin: (m: Message, forEveryone: boolean, notify: boolean) => call(m, true, forEveryone, notify).catch(fail),
    /** Unpins at once, with Undo in the toast (which pins it back the same way). */
    unpin: (p: PinnedMessage) =>
      call(p.message, false, !p.onlyForMe, false).then(
        () =>
          toast(t("pins.unpinned"), {
            label: t("pins.undo"),
            onClick: () => void call(p.message, true, !p.onlyForMe, false).catch(fail),
          }),
        fail,
      ),
    unpinAll: (conversationId: string, threadRootId: string | null) =>
      session
        .call("messages.unpinAll", { conversationId: conversationId as never, threadRootId: threadRootId as never })
        .then(() =>
          session
            .call("messages.pinned", { conversationId: conversationId as never, threadRootId: threadRootId as never })
            .then(store(session, conversationId, threadRootId)),
        )
        .catch(fail),
  }
}
