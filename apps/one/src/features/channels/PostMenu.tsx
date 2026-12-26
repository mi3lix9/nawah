// What can be done with a post: from its … button, a right click or a long press.
import {
  amChannelAdmin,
  canIn,
  channelRowById,
  isSaved,
  messageText,
  pinAction,
  pinOf,
  sameId,
  type Store,
  bigStickerOf,
} from "@nawah/client"
import type { Channel, Message } from "@nawah/contracts"
import { type ReactNode, useRef, useState } from "react"
import { threadHref } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { cn, ContextMenu, IconButton, type MenuItem, press, useToast } from "../../ui/index.ts"
import { MenuSurface } from "../../ui/Menu.tsx"
import { useMessageActions } from "../conversation/message/actions.ts"
import { usePinActions } from "../conversation/pins/actions.ts"
import { sourcesOf } from "../stickers/source.ts"
import { copyLink, copyText, useChannelActions } from "./data.ts"
import { useSlice } from "./slice.ts"

/** The same five as in a Story, and any other behind the plus. */
export const QUICK = ["❤️", "👍", "😂", "🎉", "😮"] as const

const NONE: ReadonlyArray<MenuItem> = []

const Quick = ({ m, store, close }: { m: Message; store: Store; close: () => void }) => {
  const act = useMessageActions()
  if (!canIn(store, m.conversationId, "React")) return null
  return (
    <div role="group" aria-label={t("sto.react")} className="flex items-center justify-between px-1 pb-2">
      {QUICK.map((e) => {
        const on = m.reactions.some(
          (r) => r.emoji === e && !r.sticker && r.memberIds.some((x) => sameId(x, store.me?.person.id)),
        )
        return (
          <button
            key={e}
            type="button"
            aria-label={t("body.react", { emoji: e })}
            aria-pressed={on}
            className={cn(
              "color-emoji flex h-hit w-hit items-center justify-center rounded-pill text-page",
              on ? "bg-accent-soft" : "bg-field",
              press,
            )}
            onClick={() => {
              close()
              act.react(m.id, e, !on)
            }}
          >
            {e}
          </button>
        )
      })}
      <IconButton
        label={t("moreReactions")}
        icon="plus"
        className="bg-field"
        onClick={() => {
          close()
          openSheet({ _tag: "PostEmoji", messageId: m.id })
        }}
      />
    </div>
  )
}

/** `open`: it follows the store only then; twenty posts on a moving list don't. */
const usePostMenu = (m: Message, channel: Channel, open: boolean) => {
  const store = useSlice((s) => (open ? s : null))
  const act = useMessageActions()
  const pins = usePinActions()
  const toast = useToast()
  const { setSaved } = useChannelActions()
  const above = (close: () => void) => (store ? <Quick m={m} store={store} close={close} /> : null)
  if (!store) return { items: NONE, pick: () => {}, above }
  const admin = amChannelAdmin(channelRowById(store, channel.id))
  const mine = sameId(m.authorId, store.me?.person.id)
  const saved = isSaved(store, m.id)
  const pinning = pinAction(store, m)
  const big = bigStickerOf(m)
  const sources = store.stickers === null ? [] : sourcesOf(m)
  const items: ReadonlyArray<MenuItem> = (
    [
      channel.comments || m.replyCount > 0
        ? {
            value: "comments",
            label: m.replyCount > 0 ? t("channel.comments", { count: m.replyCount }) : t("feed.comment"),
            icon: "chat",
          }
        : null,
      store.savedPosts === null
        ? null
        : { value: "save", label: t(saved ? "post.unsave" : "post.save"), icon: saved ? "bookmarkOn" : "bookmark" },
      { value: "forward", label: t("select.forward"), icon: "forward" },
      m.body === "" ? null : { value: "copy", label: t("post.copy"), icon: "copy" },
      { value: "link", label: t("ctx.copyLink"), icon: "link" },
      big ? { value: "pack", label: t("stickers.viewPack"), icon: "sticker" } : null,
      sources.length > 0 ? { value: "sticker", label: t("stickers.addFrom"), icon: "sticker" } : null,
      pinning === "pin" ? { value: "pin", label: t("pins.pin"), icon: "pin" } : null,
      pinning === "unpin" ? { value: "unpin", label: t("pins.unpin"), icon: "pinOff" } : null,
      mine && m.kind === "text" ? { value: "edit", label: t("body.edit"), icon: "edit", separated: true } : null,
      mine && m.linkPreview ? { value: "removePreview", label: t("link.removePreview"), icon: "link" } : null,
      admin && channel.topics.length > 0 ? { value: "topic", label: t("post.moveTopic"), icon: "tag" } : null,
      mine || canIn(store, m.conversationId, "ManageMessages")
        ? { value: "delete", label: t("post.delete"), icon: "trash", danger: true }
        : null,
    ] satisfies ReadonlyArray<MenuItem | null>
  ).filter((x) => x !== null)
  const pick = (v: string) => {
    switch (v) {
      case "comments":
        return act.openThread(m.id)
      case "save":
        return void setSaved(m.id, !saved)
      case "forward":
        return act.forward([m.id])
      case "copy":
        return copyText(messageText(m), toast)
      case "link":
        return copyLink(threadHref(m.id), toast)
      case "pack":
        return big ? act.openSticker(big) : undefined
      case "sticker":
        return openSheet({ _tag: "StickerEditor", sources, sticker: null, packId: null, groupId: null })
      case "pin":
        return pins.ask(m)
      case "unpin": {
        const pin = pinOf(store, m)
        return pin ? void pins.unpin(pin) : undefined
      }
      case "edit":
        return openSheet({ _tag: "EditPost", message: m })
      case "removePreview":
        return act.removeLinkPreview(m.id)
      case "topic":
        return openSheet({ _tag: "PostTopic", messageId: m.id, channelId: channel.id })
      case "delete":
        return openSheet({ _tag: "DeletePost", messageId: m.id })
    }
  }
  return { items, pick, above }
}

export const PostMenuButton = ({ m, channel }: { m: Message; channel: Channel }) => {
  const button = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState<false | "press" | "key">(false)
  const { items, pick, above } = usePostMenu(m, channel, open !== false)
  const close = () => setOpen(false)
  return (
    <>
      <span ref={button} className="flex">
        <IconButton
          label={t("post.menu")}
          icon="more"
          className="text-ink"
          aria-haspopup="menu"
          aria-expanded={open !== false}
          onClick={(e) => setOpen((e as unknown as { detail: number }).detail === 0 ? "key" : "press")}
        />
      </span>
      <MenuSurface
        label={t("post.menu")}
        items={items}
        onPick={pick}
        open={open !== false}
        onClose={close}
        anchor={button}
        align="end"
        byKey={open === "key"}
        above={above(close)}
      />
    </>
  )
}

/** A right click or a long press on the post itself. */
export const PostPress = ({ m, channel, children }: { m: Message; channel: Channel; children: ReactNode }) => {
  const [open, setOpen] = useState(false)
  const { items, pick, above } = usePostMenu(m, channel, open)
  return (
    <ContextMenu
      label={t("post.menu")}
      items={items}
      onPick={pick}
      open={open}
      onOpenChange={setOpen}
      above={above(() => setOpen(false))}
    >
      {children}
    </ContextMenu>
  )
}
