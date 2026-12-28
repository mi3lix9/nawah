// What can be done with a Thread, the same from its row, from the list of Threads and from its own top bar.
import { MUTE_CHOICES, type MuteFor, type Store, threadIsUnread } from "@nawah/client"
import { isMuted, type Message as ChatMessage } from "@nawah/contracts"
import { openSide, type Side, threadHref, useAddress } from "../../app/nav.ts"
import { threadName } from "../../app/select.ts"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Icon, type MenuItem, type MenuTitle } from "../../ui/index.ts"
import { useRowActions } from "../shell/rowActions.ts"
import { canModerateThread, useThreadActions } from "./actions.ts"

export const threadMuted = (store: Store, rootId: string) => isMuted(store.threadMuted[rootId] ?? null, Date.now())

/** Mute with its times, or Unmute: as in a chat's own menu. */
const muteItem = (store: Store, rootId: string): MenuItem =>
  threadMuted(store, rootId)
    ? { value: "unmute", label: t("mute.unmute"), icon: "bell" }
    : {
        value: "mute",
        label: t("mute.title"),
        icon: "bellOff",
        children: MUTE_CHOICES.map((c) => ({ value: `mute:${c}`, label: t(`mute.${c}`) })),
      }

export interface ThreadMenu {
  readonly title: MenuTitle
  readonly items: ReadonlyArray<MenuItem>
  readonly pick: (value: string) => void
}

export const useThreadMenu = () => {
  const { store } = useSessionState()
  const listed = useAddress().side?._tag === "threads"
  const act = useThreadActions()
  const { copyLink } = useRowActions()
  /** `elsewhere`: it is a row beside another Room, so its own is opened first. */
  return (root: ChatMessage, elsewhere?: (side: Side) => void): ThreadMenu => {
    const isThread = root.lastReplyAt !== null
    const mod = isThread && canModerateThread(store, root)
    const closed = root.threadClosedAt !== null
    // A Bot chat's Threads are never closed.
    const closable = mod && store.conversations[root.conversationId]?.conversation.kind !== "bot-chat"
    const following = store.threadSubscribed[root.id] === true
    const go = elsewhere ?? openSide
    const items = (
      [
        threadIsUnread(store, root.id) ? { value: "read", label: t("ctx.markRead"), icon: "checkCheck" } : null,
        // In that list already.
        listed && !elsewhere ? null : { value: "all", label: t("threads.all"), icon: "thread" },
        isThread ? { value: "copy", label: t("ctx.copyLink"), icon: "link" } : null,
        isThread ? muteItem(store, root.id) : null,
        isThread
          ? {
              value: "follow",
              label: following ? t("threads.unfollow") : t("threads.follow"),
              icon: following ? "minus" : "plus",
            }
          : null,
        { value: "rename", label: t("thread.rename"), icon: "edit", leads: true, separated: true },
        closable
          ? {
              value: "close",
              label: closed ? t("threads.reopenThread") : t("threads.close"),
              icon: closed ? "thread" : "lock",
            }
          : null,
        mod ? { value: "delete", label: t("threads.delete"), icon: "trash", danger: true, separated: true } : null,
      ] satisfies ReadonlyArray<MenuItem | null>
    ).filter((i) => i !== null)
    const pick = (v: string) => {
      if (v === "unmute") return void act.mute(root.id, null)
      if (v.startsWith("mute:")) return void act.mute(root.id, v.slice(5) as MuteFor)
      switch (v) {
        case "read":
          return act.markRead(root.id)
        case "all":
          return go({ _tag: "threads" })
        case "copy":
          return copyLink(threadHref(root.id))
        case "follow":
          return void act.follow(root.id, !following)
        case "rename":
          if (!elsewhere) return act.startRename(root)
          setUi({ threadRename: threadName(root) })
          return elsewhere({ _tag: "thread", rootId: root.id, pins: false })
        case "close":
          return void act.setClosed(root.id, !closed)
        case "delete":
          return act.askDelete(root.id)
      }
    }
    return {
      title: { lead: <Icon name="thread" size={22} className="text-ink-2" />, name: act.name(root) },
      items,
      pick,
    }
  }
}
