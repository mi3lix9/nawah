// A message's one menu: reactions on top, what is used most, and the rest under More. A press on the message (touch),
// Enter on it, its visible buttons, a right click, a long press and the Menu key all open this same one.
import {
  bigStickerOf,
  canIn,
  isSaved,
  messageReceipt,
  pinAction,
  pinOf,
  QUICK_REACTIONS,
  reactedWith,
  selectable,
  type Store,
} from "@nawah/client"
import { isBotMember, type Message, type Sticker } from "@nawah/contracts"
import { Gestures, useGesture } from "one/gestures"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useMobile } from "../../../app/layout.ts"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { haptic, useRefs } from "../../../motion/index.ts"
import { cn, IconButton, type MenuItem, press } from "../../../ui/index.ts"
import { MenuSurface } from "../../../ui/Menu.tsx"
import type { Anchor } from "../../../ui/place.ts"
import { useChannelActions } from "../../channels/data.ts"
import { EmojiPanel } from "../../stickers/EmojiPanelLater.tsx"
import { sourcesOf } from "../../stickers/source.ts"
import { reportMessage } from "../../reports/open.ts"
import { usePinActions } from "../pins/actions.ts"
import type { MessageActions, Pane } from "./actions.ts"
import { mayDelete, mayHide, mayReport } from "./may.ts"

/** A point (a right click), not an element. */
const isPlace = (a: unknown) => typeof (a as { w?: unknown } | null | undefined)?.w === "number"

const WEB = process.env.ONE_PLATFORM === "web"

/** Two presses this close are one double press. */
const DOUBLE = 260

/** The first five; the others are behind +. */
const QUICK = QUICK_REACTIONS.slice(0, 5)

/** What I may do with a message, in the menu's order; the less used ones are in More. */
const itemsOf = (store: Store, m: Message, pane: Pane, mine: boolean): ReadonlyArray<MenuItem> => {
  const inThread = pane === "thread"
  const c = m.conversationId
  // Until a Chat request is accepted, its one message is all there is to say.
  const asked = store.conversations[c]?.conversation.request != null
  const may = (what: Parameters<typeof canIn>[2]) => !asked && canIn(store, c, what)
  const pin = asked ? null : pinAction(store, m)
  const saved = isSaved(store, m.id)
  const room = store.conversations[c]?.conversation.kind === "room"
  const receipts = (store.conversations[c]?.receipts ?? []).filter((r) => !isBotMember(r.memberId))
  const more = (
    [
      selectable(m) ? { value: "forward", label: t("select.forward"), icon: "forward" } : null,
      pin === "pin" ? { value: "pin", label: t("pins.pin"), icon: "pin" } : null,
      pin === "unpin" ? { value: "unpin", label: t("pins.unpin"), icon: "pinOff" } : null,
      selectable(m) ? { value: "select", label: t("select.select"), icon: "check" } : null,
      // Only in the main flow, on my messages.
      !inThread && messageReceipt(store, c, m) !== null
        ? {
            value: "readBy",
            label: room
              ? `${t("receipt.readBy")} · ${t("talk.ofCount", {
                  a: receipts.filter((r) => r.readSeq >= m.seq).length,
                  b: receipts.length,
                })}`
              : t("receipt.readBy"),
            icon: "eye",
          }
        : null,
      m.channelId !== null && m.threadRootId === null && store.savedPosts !== null
        ? { value: "save", label: t(saved ? "post.unsave" : "post.save"), icon: saved ? "bookmarkOn" : "bookmark" }
        : null,
      bigStickerOf(m) ? { value: "pack", label: t("stickers.viewPack"), icon: "sticker" } : null,
      store.stickers !== null && sourcesOf(m).length > 0
        ? { value: "sticker", label: t("stickers.addFrom"), icon: "sticker" }
        : null,
      mine && m.content?._tag === "media" && m.content.items.length > 1
        ? { value: "removeOne", label: t("talk.removeOne"), icon: "image" }
        : null,
      mine && m.linkPreview ? { value: "removePreview", label: t("link.removePreview"), icon: "link" } : null,
    ] satisfies ReadonlyArray<MenuItem | null>
  ).filter((i) => i !== null)
  return (
    [
      may(inThread ? "SendInThreads" : "SendMessages")
        ? { value: "reply", label: t("body.reply"), icon: "reply", shortcut: "R" }
        : null,
      !inThread && may(m.replyCount > 0 ? "SendInThreads" : "CreateThreads")
        ? { value: "thread", label: t("body.replyInThread"), icon: "thread", shortcut: "T" }
        : null,
      m.body !== "" ? { value: "copy", label: t("talk.copy"), icon: "copy", shortcut: "C" } : null,
      mine && !asked && m.kind === "text"
        ? { value: "edit", label: t("body.edit"), icon: "edit", shortcut: "E" }
        : null,
      more.length > 0 ? { value: "more", label: t("talk.more"), icon: "more", children: more } : null,
      mayReport(store, m) ? { value: "report", label: t("report.do"), icon: "flag", danger: true } : null,
      mayDelete(store, m) || mayHide(store, m)
        ? { value: "delete", label: t("talk.delete"), icon: "trash", danger: true, shortcut: "⌫" }
        : null,
    ] satisfies ReadonlyArray<MenuItem | null>
  ).filter((i) => i !== null)
}

export const MessageMenu = ({
  m,
  store,
  pane,
  mine,
  act,
  className,
  onDouble,
  beside,
  children,
}: {
  m: Message
  store: Store
  pane: Pane
  mine: boolean
  act: MessageActions
  /** The box around the message. */
  className?: string
  /** Two quick presses; `touch`: with a finger. */
  onDouble?: (touch: boolean) => void
  /** The visible buttons, next to the message; `open` takes the pressed one. */
  beside?: (open: (from: unknown) => void) => ReactNode
  /** The message; as a function it gets the same `open`. */
  children: ReactNode | ((open: (from: unknown) => void) => ReactNode)
}) => {
  const box = useRef<HTMLDivElement | null>(null)
  const [at, setAt] = useState<{ anchor: unknown; byKey: boolean } | null>(null)
  const [shown, setShown] = useState(false)
  const [picking, setPicking] = useState(false)
  const lifts = useMobile()
  /** Its copy stands over the page: its place is empty until the copy is back. */
  const [away, setAway] = useState(false)
  const pins = usePinActions()
  const channels = useChannelActions()

  const show = (anchor: unknown, byKey = false) => {
    if (shown) return
    setAt({ anchor, byKey })
    setShown(true)
  }
  const close = () => {
    setShown(false)
    setPicking(false)
  }

  /** The finger that opened it is still down: letting go picks nothing from the menu that is now under it. */
  const held = useRef(false)
  const gesture = useGesture(
    Gestures.longPress({
      cancelsTouchesInView: true,
      onStart: (e) => {
        // A mouse has its right button.
        if (e.source !== "touch") return
        held.current = true
        show(box)
      },
      onFinalize: () => {
        // The browser's click comes after the finger is up.
        setTimeout(() => {
          held.current = false
        }, 60)
      },
    }),
  )
  const ref = useRefs(box, gesture)

  const touch = useRef(!WEB)
  const once = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(once.current), [])
  const pressed = (e: { target: unknown; currentTarget: unknown }) => {
    const target = e.target as { closest?: (s: string) => unknown }
    const own = e.currentTarget as { contains?: (n: unknown) => boolean }
    // Not a press on a link or a button in it, nor one in the menu itself, which React brings here too.
    if (held.current || own.contains?.(e.target) === false) return
    if (target.closest?.("button, a, input, textarea, video, audio, [role=button], [role=slider]")) return
    if (once.current !== undefined) {
      clearTimeout(once.current)
      once.current = undefined
      return onDouble?.(touch.current)
    }
    once.current = setTimeout(() => {
      once.current = undefined
      // A mouse selects text by pressing: it has the buttons beside the message.
      if (touch.current) show(box)
    }, DOUBLE)
  }

  const may =
    canIn(store, m.conversationId, "React") && store.conversations[m.conversationId]?.conversation.request == null
  const react = (emoji: string, on: boolean, picked = false) => {
    close()
    haptic("select")
    act.react(m.id, emoji, on, picked)
  }
  const pick = (v: string) => {
    close()
    switch (v) {
      case "reply":
        return act.reply(m, pane === "thread")
      case "thread":
        return act.openThread(m.id, true)
      case "copy":
        return void act.copy(m.body)
      case "edit":
        return act.edit(m, pane === "thread")
      case "forward":
        return act.forward([m.id])
      case "pin":
        return pins.ask(m)
      case "unpin": {
        const pin = pinOf(store, m)
        return pin ? void pins.unpin(pin) : undefined
      }
      case "select":
        return act.select(m, pane)
      case "readBy":
        return openSheet({ _tag: "ReadBy", messageId: m.id })
      case "save":
        return void channels.setSaved(m.id, !isSaved(store, m.id))
      case "pack": {
        const big = bigStickerOf(m)
        return big ? act.openSticker(big) : undefined
      }
      case "sticker":
        return openSheet({
          _tag: "StickerEditor",
          sources: sourcesOf(m),
          sticker: null,
          packId: null,
          groupId: null,
        })
      case "removeOne":
        return openSheet({ _tag: "AlbumItems", messageId: m.id })
      case "removePreview":
        return act.removeLinkPreview(m.id)
      case "report":
        return reportMessage(store, m)
      case "delete":
        return openSheet({ _tag: "DeleteMessages", ids: [m.id] })
    }
  }
  const above = !may ? null : picking ? (
    <div role="group" aria-label={t("moreReactions")} className="flex h-96 flex-col">
      <EmojiPanel
        onEmoji={(c) => react(c, true, true)}
        onSticker={(sticker: Sticker) => {
          close()
          act.reactSticker(m.id, sticker, true, true)
        }}
      />
    </div>
  ) : (
    <div role="group" aria-label={t("quickReactions")} className="flex items-center justify-between gap-1 px-1 pb-2">
      {QUICK.map((e) => {
        const on = reactedWith(store, m, e)
        return (
          <button
            key={e}
            type="button"
            aria-pressed={on}
            aria-label={t("body.react", { emoji: e })}
            className={cn(
              "flex h-12 w-12 min-w-0 items-center justify-center rounded-pill text-emoji",
              on ? "bg-accent" : "bg-field",
              press,
            )}
            onClick={() => react(e, !on)}
          >
            {e}
          </button>
        )
      })}
      <IconButton
        label={t("moreReactions")}
        icon="plus"
        className="h-12 w-12 bg-field"
        onClick={() => setPicking(true)}
      />
    </div>
  )
  const open = (from: unknown) => show(from ?? box)
  const content = typeof children === "function" ? children(open) : children
  return (
    <>
      <div
        ref={ref}
        className={className}
        style={away && lifts ? { opacity: 0 } : undefined}
        onPointerDown={(e) => {
          touch.current = !WEB || e.pointerType !== "mouse"
        }}
        // The finger that held a name or a link opened this menu, not the link.
        onClickCapture={(e) => {
          if (!held.current) return
          e.preventDefault()
          e.stopPropagation()
        }}
        onClick={pressed}
        // Android sends this for its own long press, and the gesture above then never starts.
        onContextMenu={
          WEB
            ? (e) => {
                e.preventDefault()
                e.stopPropagation()
                const p = e as unknown as { clientX: number; clientY: number; button: number }
                if (p.button === 2) show({ x: p.clientX, y: p.clientY, w: 0, h: 0 } satisfies Anchor)
              }
            : undefined
        }
        onKeyDown={(e) => {
          const onIt = (e.target as { dataset?: { stop?: string } }).dataset?.stop !== undefined
          const menuKey = e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)
          if (!menuKey && !(onIt && (e.key === "Enter" || e.key === " "))) return
          e.preventDefault()
          e.stopPropagation()
          show(box, true)
        }}
      >
        {content}
      </div>
      {beside?.(open)}
      {/* Built when it is first asked for: a chat has hundreds of messages, and a menu opens on few. */}
      {at === null ? null : (
        <MenuSurface
          label={t("body.actions")}
          items={picking ? [] : itemsOf(store, m, pane, mine)}
          onPick={pick}
          open={shown}
          still={() => held.current}
          // The button that opened it has the focus back, and so does what was opened from the menu; else the message.
          opener={isPlace(at.anchor) ? box : (at.anchor ?? box)}
          lift={lifts ? content : undefined}
          onLifted={setAway}
          onGone={() => setAway(false)}
          onClose={() => {
            if (!held.current) close()
          }}
          anchor={at.anchor ?? box}
          align={mine ? "end" : "start"}
          byKey={at.byKey}
          above={above}
        />
      )}
    </>
  )
}
