// The message's menu (Telegram's, from apps/web/src/features/conversation/view.ts MessageMenu): quick reactions in
// a capsule above, then who read it and the actions. Right click (web) or a long press (native) opens it.
import {
  bigStickerOf,
  canIn,
  directory,
  isSaved,
  messageReceipt,
  pinAction,
  pinOf,
  QUICK_REACTIONS as QUICK,
  readByLabel,
  receiptWords,
  selectable,
  type Store,
  whoOf,
} from "@nawah/client"
import type { Message, MessageReceipt, Sticker } from "@nawah/contracts"
import { useWindowSize } from "one"
import { type ReactNode, useState } from "react"
import { t } from "../../../i18n.ts"
import { BottomSheet, ContextMenu, type ContextMenuItem, frosted, Icon } from "../../../ui/index.ts"
import type { MessageActions, Pane } from "./actions.ts"
import { openSheet } from "../../../app/ui.ts"
import { EmojiPanel } from "../../stickers/EmojiPanel.tsx"
import { sourcesOf } from "../../stickers/source.ts"
import { Glyph, WhoAvatar } from "./parts.tsx"
import { usePinActions } from "../pins/actions.ts"
import { useChannelActions } from "../../channels/data.ts"

/** Web and Android draw the menu (reactions capsule, who read it); iOS presents a native menu of items alone. */
const drawn = process.env.ONE_PLATFORM !== "ios"

/** Who has my message: a chat says when; a room, how many read. Opens to the list. */
const ReadBy = ({ store, m, list }: { store: Store; m: Message; list: ReadonlyArray<MessageReceipt> | null }) => {
  const [open, setOpen] = useState(!drawn)
  const dir = directory(store)
  return (
    <div data-read-by="" className="border-b border-[var(--rule)] pb-1">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full cursor-default items-center gap-2 rounded-md px-2 py-2 text-start outline-none hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]"
        onClick={() => setOpen(!open)}
      >
        <Glyph state="read" />
        <span className="flex-1">{readByLabel(store, m, list)}</span>
        <span className="flex rtl:-scale-x-100">
          <Icon name={open ? "chevronDown" : "chevronRight"} size={14} />
        </span>
      </button>
      {open ? (
        <div role="group" aria-label={t("receipt.readBy")} className="max-h-56 overflow-y-auto">
          {list === null ? (
            <p role="status" className="px-3 py-2 text-[var(--muted)]">
              {t("common.loading")}
            </p>
          ) : (
            list.map((r) => {
              const w = whoOf(dir, r.memberId)
              return (
                <div key={r.memberId} role="presentation" className="flex items-center gap-2 px-3 py-1.5">
                  <WhoAvatar who={w} size={24} />
                  <span className="min-w-0 flex-1 truncate">{w.name}</span>
                  <span className="text-xs text-[var(--muted)] tabular-nums">{receiptWords(r)}</span>
                </div>
              )
            })
          )}
        </div>
      ) : null}
    </div>
  )
}

interface Box {
  getBoundingClientRect(): { readonly left: number; readonly right: number }
  style: { translate: string }
}
/** The web's reaction bar is wider than the menu it floats over: near a screen edge it slides back in. */
const keepOnScreen = (width: number) => (el: unknown) => {
  if (process.env.ONE_PLATFORM !== "web" || !el) return
  const box = el as Box
  // The menu takes its size and place a frame or two after it opens.
  const place = (tries: number) => {
    box.style.translate = ""
    const r = box.getBoundingClientRect()
    if (r.right === r.left) return void (tries > 0 && requestAnimationFrame(() => place(tries - 1)))
    const by = r.right > width - 8 ? width - 8 - r.right : r.left < 8 ? 8 - r.left : 0
    if (by !== 0) box.style.translate = `${by}px`
  }
  requestAnimationFrame(() => place(10))
}

export const MessageMenu = ({
  m,
  store,
  pane,
  mine,
  act,
  className,
  children,
}: {
  m: Message
  store: Store
  pane: Pane
  mine: boolean
  act: MessageActions
  /** The trigger box's class: it is the row's flex item, so the bubble column's width limit goes on it. */
  className?: string
  children: ReactNode
}) => {
  const inThread = pane === "thread"
  const { width } = useWindowSize()
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  /** iOS: the reactions or who read it, in a bottom sheet (its native menu draws items only). */
  const [sheet, setSheet] = useState<"react" | "readBy" | null>(null)
  const [receipts, setReceipts] = useState<ReadonlyArray<MessageReceipt> | null>(null)
  const pins = usePinActions()
  const channels = useChannelActions()
  const saved = isSaved(store, m.id)
  // Pin or Unpin: a pinnable message and the right to pin here, or a pin only I see (SPEC decision 15).
  const pinning = pinAction(store, m)
  // Who read it shows only in the main flow's menu, on my messages.
  const readBy = !inThread && messageReceipt(store, m.conversationId, m) !== null
  const loadReceipts = () => {
    setReceipts(null)
    act.readBy(m.id).then(setReceipts, () => {})
  }
  // Room permissions: deleting others' messages, reacting, starting a Thread, replying in the main flow.
  const mod = canIn(store, m.conversationId, "ManageMessages")
  const reactOk = canIn(store, m.conversationId, "React")
  const threadOk =
    m.replyCount > 0 ? canIn(store, m.conversationId, "SendInThreads") : canIn(store, m.conversationId, "CreateThreads")
  const replyOk = canIn(store, m.conversationId, inThread ? "SendInThreads" : "SendMessages")
  const big = bigStickerOf(m)
  const sources = store.stickers === null ? [] : sourcesOf(m)
  const items = (
    [
      drawn || !reactOk ? null : { value: "moreReactions", label: t("moreReactions"), icon: "smile" },
      drawn || !readBy ? null : { value: "readBy", label: t("receipt.readBy"), icon: "check" },
      replyOk ? { value: "reply", label: t("body.reply"), icon: "reply" } : null,
      inThread || !threadOk ? null : { value: "thread", label: t("body.replyInThread"), icon: "thread" },
      m.body !== "" ? { value: "copy", label: t("ctx.copyText"), icon: "copy" } : null,
      big ? { value: "pack", label: t("stickers.viewPack"), icon: "sticker" } : null,
      sources.length > 0 ? { value: "sticker", label: t("stickers.addFrom"), icon: "sticker" } : null,
      selectable(m) ? { value: "forward", label: t("select.forward"), icon: "send" } : null,
      m.channelId !== null && m.threadRootId === null && m.deletedAt === null && store.savedPosts !== null
        ? { value: "save", label: t(saved ? "post.unsave" : "post.save"), icon: saved ? "bookmarkOn" : "bookmark" }
        : null,
      pinning === "pin" ? { value: "pin", label: t("pins.pin"), icon: "pin" } : null,
      pinning === "unpin" ? { value: "unpin", label: t("pins.unpin"), icon: "pinOff" } : null,
      selectable(m) ? { value: "select", label: t("select.select"), icon: "check" } : null,
      mine && m.kind === "text" ? { value: "edit", label: t("body.edit"), icon: "edit" } : null,
      mine && m.linkPreview ? { value: "removePreview", label: t("link.removePreview"), icon: "link" } : null,
      mine || mod ? { value: "delete", label: t("body.delete"), icon: "trash", danger: true, separated: true } : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  const close = () => {
    setOpen(false)
    setPicking(false)
  }
  const react = (emoji: string, picked = false) => {
    close()
    setSheet(null)
    act.react(m.id, emoji, true, picked)
  }
  const reactSticker = (sticker: Sticker) => {
    close()
    setSheet(null)
    act.reactSticker(m.id, sticker, true, true)
  }
  const panel = <EmojiPanel onEmoji={(c) => react(c, true)} onSticker={reactSticker} />
  const pick = (v: string) => {
    close()
    switch (v) {
      case "pack":
        return big ? act.openSticker(big) : undefined
      case "sticker":
        return openSheet({ _tag: "StickerEditor", sources, sticker: null, packId: null, groupId: null })
      case "moreReactions":
        return setSheet("react")
      case "readBy":
        loadReceipts()
        return setSheet("readBy")
      case "reply":
        return act.reply(m, inThread)
      case "thread":
        return act.openThread(m.id)
      case "copy":
        return void act.copy(m.body)
      case "forward":
        return act.forward([m.id])
      case "save":
        return void channels.setSaved(m.id, !saved)
      case "pin":
        return pins.ask(m)
      case "unpin": {
        const pin = pinOf(store, m)
        return pin ? void pins.unpin(pin) : undefined
      }
      case "select":
        return act.select(m, pane)
      case "edit":
        return act.edit(m)
      case "removePreview":
        return act.removeLinkPreview(m.id)
      case "delete":
        return void act.delete(m.id)
    }
  }
  const quick = (
    <div className="flex items-center gap-0.5 rounded-full p-1">
      {QUICK.map((e) => (
        <button
          key={e}
          type="button"
          aria-label={t("body.react", { emoji: e })}
          className="flex h-10 w-10 cursor-default items-center justify-center rounded-full text-2xl outline-none transition-transform duration-100 hover:scale-110 hover:bg-[var(--hover)] focus-visible:scale-110 focus-visible:bg-[var(--hover)]"
          onClick={() => react(e)}
        >
          {e}
        </button>
      ))}
      {drawn ? (
        <button
          type="button"
          aria-label={t("moreReactions")}
          className="ms-0.5 flex h-8 w-8 cursor-default items-center justify-center rounded-full bg-[var(--hover)] text-[var(--ink-2)] outline-none hover:bg-[var(--selected)]"
          onClick={() => setPicking(true)}
        >
          <Icon name="chevronDown" size={18} />
        </button>
      ) : null}
    </div>
  )
  return (
    <>
      <ContextMenu
        lift
        label={t("body.actions")}
        className={className}
        open={open}
        onOpenChange={(o) => {
          if (o && readBy && drawn) loadReceipts()
          if (o) setOpen(true)
          else close()
        }}
        items={picking ? [] : items}
        onPick={pick}
        header={drawn && readBy && !picking ? <ReadBy store={store} m={m} list={receipts} /> : null}
        // Telegram: the reactions float in their own capsule over the menu; ⌄ opens every emoji in its place.
        above={
          drawn && reactOk ? (
            // Android: in the menu's measured box (above the card), so the bar stays on screen too.
            <div
              // Every message has its bar, hidden: only the open one is measured.
              ref={open ? keepOnScreen(width) : undefined}
              className={
                picking
                  ? ""
                  : process.env.ONE_PLATFORM === "android"
                    ? "mb-2 self-start"
                    : "absolute start-0 bottom-full mb-2"
              }
            >
              {picking ? (
                <div
                  role="group"
                  aria-label={t("moreReactions")}
                  // Android draws no menu card when there are no items, so the picker brings its own.
                  className={`flex h-96 w-[min(calc(100vw-16px),360px)] flex-col overflow-hidden rounded-2xl ${process.env.ONE_PLATFORM === "android" ? frosted : ""}`}
                >
                  {panel}
                </div>
              ) : (
                <div className={`rounded-full ${frosted}`}>{quick}</div>
              )}
            </div>
          ) : null
        }
      >
        {children}
      </ContextMenu>
      {drawn ? null : (
        <BottomSheet
          label={sheet === "readBy" ? t("receipt.readBy") : t("moreReactions")}
          open={sheet !== null}
          onOpenChange={(o) => !o && setSheet(null)}
          className="flex max-h-[70vh] flex-col p-0"
        >
          {sheet === "readBy" ? (
            <ReadBy store={store} m={m} list={receipts} />
          ) : (
            <div className="flex h-96 flex-col">
              <div className="flex justify-center">{quick}</div>
              {panel}
            </div>
          )}
        </BottomSheet>
      )}
    </>
  )
}
