// Pinned messages: the line under a chat's name, and the list in the side pane.
import {
  canPin,
  canUnpinAll,
  directory,
  flowPinsOf,
  homeRowTitle,
  shownText,
  nextPinIndex,
  rowTime,
  sameId,
  type Store,
  whoOf,
} from "@nawah/client"
import type { PinnedMessage } from "@nawah/contracts"
import { useState } from "react"
import { useMobile } from "../../../app/layout.ts"
import { openSheet, useUi } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, cn, Empty, Failed, Icon, IconButton, press, SkeletonRows } from "../../../ui/index.ts"
import { pressRow, ringInside } from "../../../ui/press.ts"
import { jumpToMessage } from "../jump.ts"
import { SidePage } from "../SidePage.tsx"
import { closePins, togglePins, usePinActions, usePins } from "./actions.ts"

/** A conversation's name, for the line under a side page's title. */
export const placeName = (store: Store, conversationId: string): string | null => {
  const c = store.conversations[conversationId]?.conversation
  const group = c?.groupId ? store.groups[c.groupId] : undefined
  if (group)
    return group.rooms.length === 1
      ? group.group.name
      : (group.rooms.find((r) => r.room.conversationId === conversationId)?.room.name ?? null)
  const row = store.home.find((r) => r.type === "conversation" && r.conversation.id === conversationId)
  return row ? homeRowTitle(row) : null
}

/**
 * Under the name in the top bar: the newest pinned message. A press goes to it and brings up the one before; with more
 * than one, the button at its end lists them all. Nothing when nothing is pinned.
 */
export const PinLine = ({ conversationId, threadRootId }: { conversationId: string; threadRootId: string | null }) => {
  const session = useSession()
  const { store } = useSessionState()
  usePins(conversationId, threadRootId)
  const pins = flowPinsOf(store, conversationId, threadRootId) ?? []
  const [at, setAt] = useState(0)
  const open = useUi((u) => u.pinsPanel?.conversationId === conversationId && u.pinsPanel.threadRootId === threadRootId)
  if (pins.length === 0) return null
  const index = Math.min(at, pins.length - 1)
  const pin = pins[index]!
  const text = shownText(store, pin.message) || t("pins.empty")
  return (
    <div data-pin-line="" className="relative flex min-h-hit items-center border-t border-glass-border">
      <button
        type="button"
        className={cn(
          "flex min-h-hit min-w-0 flex-1 items-center gap-2 px-4 text-start text-meta",
          pressRow,
          ringInside,
        )}
        onClick={() => {
          jumpToMessage(session, pin.message)
          setAt(nextPinIndex(pins.length, index))
        }}
      >
        <Icon name="pin" size={18} className="text-ink-2" />
        <b className="shrink-0 font-semibold text-accent-text">
          {pins.length === 1 ? t("talk.pinned") : `${t("talk.pinned")} ${pins.length - index}/${pins.length}`}
        </b>
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {text}
        </span>
      </button>
      <IconButton label={t("pins.all")} icon="pinList" aria-pressed={open} onClick={() => togglePins(threadRootId)} />
    </div>
  )
}

const PinRow = ({ pin, canUnpin }: { pin: PinnedMessage; canUnpin: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const act = usePinActions()
  const mobile = useMobile()
  const dir = directory(store)
  const mine = sameId(pin.pinnedBy, store.me?.person.id)
  const by = pin.onlyForMe
    ? t("pins.onlyForYou")
    : t("pins.pinnedBy", {
        name: mine ? t("pins.you") : iso(whoOf(dir, pin.pinnedBy).name),
        time: rowTime(pin.pinnedAt, Date.now()),
      })
  const text = shownText(store, pin.message) || t("pins.empty")
  return (
    <li className="flex items-center gap-1 pe-2">
      <button
        type="button"
        data-pin-row={pin.message.id}
        className={cn("flex min-h-row min-w-0 flex-1 flex-col px-4 py-2 text-start text-ink", pressRow, ringInside)}
        onClick={() => {
          // With one pane the list covers the chat: it closes so the jump shows.
          if (mobile) closePins()
          jumpToMessage(session, pin.message)
        }}
      >
        <span dir="auto" className="block truncate text-sub font-semibold">
          {whoOf(dir, pin.message.authorId).name}
        </span>
        <span dir="auto" className="line-clamp-2 text-body wrap-anywhere">
          {text}
        </span>
        <span className="text-meta text-muted">{by}</span>
      </button>
      {canUnpin || pin.onlyForMe ? (
        <button
          type="button"
          aria-label={`${t("pins.unpin")}: ${text}`}
          className={cn(
            "flex min-h-hit items-center justify-center shrink-0 rounded-pill px-3 text-sub font-semibold text-accent-text",
            press,
          )}
          onClick={() => void act.unpin(pin)}
        >
          {t("pins.unpin")}
        </button>
      ) : null}
    </li>
  )
}

export const PinsList = ({ conversationId, threadRootId }: { conversationId: string; threadRootId: string | null }) => {
  const { store } = useSessionState()
  const { failed, retry } = usePins(conversationId, threadRootId)
  const pins = flowPinsOf(store, conversationId, threadRootId)
  const right = canPin(store, conversationId)
  return (
    <SidePage
      title={t("talk.pinnedMessages")}
      sub={placeName(store, conversationId)}
      onClose={closePins}
      foot={
        canUnpinAll(store, conversationId, threadRootId) ? (
          <Button
            wide
            className="text-danger"
            onClick={() => openSheet({ _tag: "UnpinAll", conversationId, threadRootId })}
          >
            {t("pins.unpinAll")}
          </Button>
        ) : null
      }
    >
      {pins === undefined ? (
        failed ? (
          <Failed title={t("talk.pinsFailed")} onRetry={retry} />
        ) : (
          <SkeletonRows />
        )
      ) : pins.length === 0 ? (
        <Empty icon="pin" title={t("talk.pinsNone")} text={t("talk.pinsNoneText")} />
      ) : (
        <ul aria-label={t("talk.pinnedMessages")} className="m-0 flex list-none flex-col p-0">
          {pins.map((p) => (
            <PinRow key={`${p.message.id}-${p.onlyForMe}`} pin={p} canUnpin={right} />
          ))}
        </ul>
      )}
    </SidePage>
  )
}

/** The side pane's Pinned list. A Thread shows its own pins inside its pane. */
export const PinsPanel = () => {
  const p = useUi((u) => u.pinsPanel)
  return p ? <PinsList conversationId={p.conversationId} threadRootId={p.threadRootId} /> : null
}
