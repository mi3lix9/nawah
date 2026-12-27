// Pinned messages (SPEC decision 15): loading a flow's pins, pinning and unpinning.
import { pinFlowKey, withPins } from "@nawah/client"
import type { Message, PinnedMessage } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { back, closeSide, openSide, sideNow } from "../../../app/nav.ts"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import type { Session } from "../../../session/session.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { useToast } from "../../../ui/index.ts"

const store =
  (session: Session, conversationId: string, threadRootId: string | null) => (pins: ReadonlyArray<PinnedMessage>) =>
    session.update((s) => withPins(s, conversationId, threadRootId, pins))

/** Loads a flow's pins once it's on screen; live messages keep them fresh after that (session.ts). */
export const usePins = (conversationId: string | null, threadRootId: string | null) => {
  const session = useSession()
  const { store: s } = useSessionState()
  const loaded = conversationId !== null && s.pins[pinFlowKey(conversationId, threadRootId)] !== undefined
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (conversationId === null || loaded) return
    let live = true
    setFailed(false)
    session
      .call("messages.pinned", { conversationId: conversationId as never, threadRootId: threadRootId as never })
      .then(store(session, conversationId, threadRootId), () => live && setFailed(true))
    return () => {
      live = false
    }
  }, [session, conversationId, threadRootId, loaded, tries])
  return { failed, retry: () => setTries((n) => n + 1) }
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
