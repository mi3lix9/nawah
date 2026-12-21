// Pinned messages (SPEC decision 15), Telegram macOS-style: the header's pin capsule, the Pinned side sheet (a full
// page with Back on a phone), the Pin dialog with its one checkbox by chat type, and Unpin all's confirm.
import {
  canPin,
  canUnpinAll,
  directory,
  messageText,
  nextPinIndex,
  pinChoice,
  flowPinsOf,
  rowTime,
  sameId,
  shownName,
  whoOf,
} from "@nawah/client"
import type { PinnedMessage } from "@nawah/contracts"
import { useState } from "react"
import { useMobile } from "../../../app/mobile.ts"
import { openSheet, useUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, Checkbox, cn, Icon, IconButton, Sheet } from "../../../ui/index.ts"
import { GlassFill } from "../../../ui/GlassFill"
import { useEscape } from "../../auth/story.ts"
import { useMembersFit } from "../MembersPanel.tsx"
import { WhoAvatar } from "../../shell/avatars.tsx"
import { closePins, jumpToMessage, togglePins, usePinActions, usePins } from "./actions.ts"

const web = process.env.ONE_PLATFORM === "web"

/** At most this many segment marks; past it they window around the shown pin, like Telegram's. */
const SEGMENTS = 4

/** The vertical marks: one per pin, oldest at the top; the shown one is solid. */
const Segments = ({ count, shown }: { count: number; shown: number }) => {
  const n = Math.min(count, SEGMENTS)
  // `shown` counts from the oldest (0); keep it inside the window.
  const start = Math.min(Math.max(shown - (n - 1), 0), count - n)
  return (
    <span aria-hidden="true" className="flex h-8 w-[3px] shrink-0 flex-col gap-[2px]">
      {Array.from({ length: n }, (_, i) => (
        <span
          key={i}
          className={cn(
            "min-h-0 flex-1 rounded-full",
            start + i === shown ? "bg-[var(--accent)]" : "bg-[color-mix(in_srgb,var(--accent)_40%,transparent)]",
          )}
        />
      ))}
    </span>
  )
}

/**
 * The header's middle capsule: the flow's newest pin first ("Pinned message 3 of 3"), a click jumps to it and steps to
 * the next older one; the list icon at the end opens the Pinned side sheet. Nothing when the flow has no pins. On a
 * phone it sits on its own line under the header (TopBar places it).
 */
export const PinCapsule = ({
  conversationId,
  threadRootId,
  standalone,
}: {
  conversationId: string
  threadRootId: string | null
  /** Its own line in the layout (a room's thread panel, iOS under the native header), not in a TopBar. */
  standalone?: boolean
}) => {
  const session = useSession()
  const { store } = useSessionState()
  usePins(conversationId, threadRootId)
  const pins = flowPinsOf(store, conversationId, threadRootId) ?? []
  const [at, setAt] = useState(0)
  const open = useUi((u) => u.pinsPanel?.conversationId === conversationId && u.pinsPanel.threadRootId === threadRootId)
  if (pins.length === 0) return null
  const index = Math.min(at, pins.length - 1)
  const pin = pins[index]!
  const number = pins.length - index
  return (
    <div
      data-pin-capsule={standalone ? "standalone" : ""}
      data-glass=""
      className={cn(
        "pin-capsule relative flex min-w-0 items-center gap-1 ps-3.5 pe-1.5",
        standalone && "pin-capsule-line",
      )}
    >
      <GlassFill strong />
      <button
        type="button"
        aria-label={t("pins.showPinned", { text: messageText(pin.message) })}
        className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch text-start"
        onClick={() => {
          jumpToMessage(session, pin.message)
          setAt(nextPinIndex(pins.length, index))
        }}
      >
        <Segments count={pins.length} shown={number - 1} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] leading-4 font-semibold text-[var(--accent)]">
            {pins.length === 1 ? t("pins.one") : t("pins.nOfCount", { n: number, count: pins.length })}
          </span>
          <span dir="auto" className="block truncate text-[13.5px] leading-5 text-[var(--ink-2)]">
            {messageText(pin.message) || t("pins.empty")}
          </span>
        </span>
      </button>
      <IconButton
        label={t("pins.all")}
        icon="pinList"
        aria-pressed={open}
        className={cn("shrink-0", open && "bg-[var(--hover)] text-[var(--ink)]")}
        onClick={() => togglePins(conversationId, threadRootId)}
      />
      {/* Android and iOS: the side sheet is a full screen with Back. */}
      {web ? null : (
        <Sheet label={t("pins.title", { count: pins.length })} open={open} onCancel={closePins} full>
          <PinsList conversationId={conversationId} threadRootId={threadRootId} />
        </Sheet>
      )}
    </div>
  )
}

const PinRow = ({ pin, canUnpin }: { pin: PinnedMessage; canUnpin: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const act = usePinActions()
  const mobile = useMobile()
  const dir = directory(store)
  const who = whoOf(dir, pin.message.authorId)
  const by = whoOf(dir, pin.pinnedBy)
  const now = Date.now()
  const mine = sameId(pin.pinnedBy, store.me?.person.id)
  return (
    <li className="group relative">
      <button
        type="button"
        data-pin-row={pin.message.id}
        className={cn(
          "flex w-full items-start gap-2.5 rounded-lg px-3 py-2.5 text-start transition hover:bg-[var(--hover)]",
          (canUnpin || pin.onlyForMe) && "max-md:pe-12",
        )}
        onClick={() => {
          // On a phone the sheet covers the chat: it closes so the jump shows.
          if (mobile || !web) closePins()
          jumpToMessage(session, pin.message)
        }}
      >
        <WhoAvatar who={who} size={32} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold">
              {who.name}
            </span>
            <span className="shrink-0 text-[11px] text-[var(--muted)] tabular-nums md:group-hover:invisible">
              {rowTime(pin.message.createdAt, now)}
            </span>
          </span>
          <span dir="auto" className="line-clamp-2 text-[13px] leading-[18px] text-[var(--ink-2)]">
            {messageText(pin.message) || t("pins.empty")}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[var(--muted)]">
            {pin.onlyForMe ? (
              <span className="font-medium text-[var(--accent)]">{t("pins.onlyForYou")}</span>
            ) : (
              <span>
                {t("pins.pinnedBy", { name: mine ? t("pins.you") : by.name, time: rowTime(pin.pinnedAt, now) })}
              </span>
            )}
          </span>
        </span>
      </button>
      {canUnpin || pin.onlyForMe ? (
        <IconButton
          label={t("pins.unpin")}
          icon="close"
          size={14}
          className="absolute end-2 top-2 h-7 w-7 bg-[var(--bg)] opacity-0 shadow-xs group-hover:opacity-100 focus-visible:opacity-100 max-md:top-1/2 max-md:-translate-y-1/2 max-md:opacity-100 max-md:shadow-none"
          onClick={() => void act.unpin(pin)}
        />
      ) : null}
    </li>
  )
}

/** The Pinned list: "N pinned messages", newest pin first, Unpin all at the bottom when I may. */
export const PinsList = ({ conversationId, threadRootId }: { conversationId: string; threadRootId: string | null }) => {
  const { store } = useSessionState()
  usePins(conversationId, threadRootId)
  const pins = flowPinsOf(store, conversationId, threadRootId)
  const right = canPin(store, conversationId)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-[65px] shrink-0 items-center gap-2 border-b border-[var(--rule)] ps-2 pe-2 md:ps-4">
        <IconButton label={t("common.back")} icon="back" className="rtl:-scale-x-100 md:hidden" onClick={closePins} />
        <span className="text-[var(--accent)] max-md:hidden">
          <Icon name="pin" size={18} />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
          {pins === undefined || pins.length === 0 ? t("pins.titleBare") : t("pins.title", { count: pins.length })}
        </h2>
        <IconButton label={t("common.close")} icon="close" size={18} className="max-md:hidden" onClick={closePins} />
      </header>
      <div className="min-h-0 flex-auto overflow-y-auto px-2 py-2">
        {pins === undefined ? (
          <p role="status" className="p-4 text-sm text-[var(--muted)]">
            {t("common.loading")}
          </p>
        ) : pins.length === 0 ? (
          <p className="p-4 text-center text-sm text-[var(--muted)]">{t("pins.none")}</p>
        ) : (
          <ul aria-label={t("pins.titleBare")} className="flex flex-col gap-0.5">
            {pins.map((p) => (
              <PinRow key={`${p.message.id}-${p.onlyForMe}`} pin={p} canUnpin={right} />
            ))}
          </ul>
        )}
      </div>
      {canUnpinAll(store, conversationId, threadRootId) ? (
        <footer className="shrink-0 border-t border-[var(--rule)] p-2">
          <button
            type="button"
            className="h-10 w-full rounded-lg text-sm font-semibold text-[var(--danger)] transition hover:bg-[var(--danger-soft)]"
            onClick={() => openSheet({ _tag: "UnpinAll", conversationId, threadRootId })}
          >
            {t("pins.unpinAll")}
          </button>
        </footer>
      ) : null}
    </div>
  )
}

export const PINS_WIDTH = 340

/**
 * The Pinned side sheet (web): docked beside the messages like Members and Threads when it fits, over the page
 * otherwise, a full page on a phone. One side sheet at a time. A room's thread shows its own pins inside its panel.
 */
export const PinsPanel = ({ conversationId }: { conversationId: string }) => {
  const p = useUi((u) => (u.pinsPanel?.conversationId === conversationId ? u.pinsPanel : null))
  const inThreadPanel = useUi((u) => u.pinsPanel?.threadRootId != null && u.pinsPanel.threadRootId === u.threadRootId)
  const { store } = useSessionState()
  const fit = useMembersFit(PINS_WIDTH)
  useEscape(p ? closePins : noop)
  const botPage = store.conversations[conversationId]?.conversation.kind === "bot-chat"
  if (!p || (inThreadPanel && !botPage)) return null
  const over = !fit
  return (
    <>
      {over ? (
        <div data-pins-scrim="" className="fixed inset-0 z-30 bg-black/30 max-md:hidden" onClick={closePins} />
      ) : null}
      <aside
        aria-label={t("pins.titleBare")}
        data-pins-panel={over ? "over" : "docked"}
        className={cn(
          "flex min-h-0 shrink-0 flex-col border-s border-[var(--rule)] bg-[var(--surface)]",
          over
            ? "enter-end fixed inset-y-0 end-0 z-40 w-[min(360px,88vw)] shadow-[var(--shadow)] max-md:w-full max-md:border-0 max-md:bg-[var(--bg)]"
            : "relative z-30",
        )}
        style={over ? {} : { width: PINS_WIDTH }}
      >
        <PinsList conversationId={p.conversationId} threadRootId={p.threadRootId} />
      </aside>
    </>
  )
}

const noop = () => {}

/** "Pin this message?": "Notify members" in a room (on), "Also pin for Name" in a 1:1 Chat (on), nothing in a Bot chat. */
export const PinMessageConfirm = ({ messageId }: { messageId: string }) => {
  const { store } = useSessionState()
  const act = usePinActions()
  const [checked, setChecked] = useState(true)
  const m = Object.values(store.messages)
    .concat(Object.values(store.threads))
    .flat()
    .find((x) => x.id === messageId)
  if (!m) return null
  const choice = pinChoice(store, m.conversationId)
  const view = store.conversations[m.conversationId]
  const other = view?.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
  const room =
    choice === "notify" && view?.conversation.groupId
      ? store.groups[view.conversation.groupId]?.rooms.find((r) => r.room.conversationId === m.conversationId)?.room
      : undefined
  const confirm = () => {
    openSheet(null)
    void act.pin(m, choice === "both" ? checked : true, choice === "notify" && checked)
  }
  return (
    <div className="flex flex-col gap-4 p-5">
      {choice === "notify" ? (
        <p className="text-sm text-[var(--ink-2)]">
          {room ? t("pins.askRoom", { room: room.name }) : t("pins.askEveryone")}
        </p>
      ) : null}
      {choice === "notify" ? (
        <Checkbox label={t("pins.notify")} checked={checked} onToggle={setChecked} />
      ) : choice === "both" && other ? (
        <Checkbox
          label={t("pins.alsoFor", { name: shownName(other.person) })}
          checked={checked}
          onToggle={setChecked}
        />
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => openSheet(null)}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" onClick={confirm}>
          <Icon name="pin" size={16} />
          {t("pins.pin")}
        </Button>
      </div>
    </div>
  )
}

/** "Unpin all", asked once. */
export const UnpinAllConfirm = ({
  conversationId,
  threadRootId,
}: {
  conversationId: string
  threadRootId: string | null
}) => {
  const act = usePinActions()
  const { store } = useSessionState()
  const count = flowPinsOf(store, conversationId, threadRootId)?.length ?? 0
  return (
    <div className="flex flex-col gap-4 p-5">
      <p className="text-sm text-[var(--ink-2)]">{t("pins.unpinAllBody", { count })}</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => openSheet(null)}>
          {t("common.cancel")}
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            openSheet(null)
            void act.unpinAll(conversationId, threadRootId)
          }}
        >
          <Icon name="pinOff" size={16} />
          {t("pins.unpinAll")}
        </Button>
      </div>
    </div>
  )
}
