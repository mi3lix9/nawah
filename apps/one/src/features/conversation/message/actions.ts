// A message's actions, as apps/web/src/app/App.ts + commands.ts run them (React, Edit, Delete, Copy, Decide, …).
import { type Approval, type ApprovalDecision, type Message, type Sticker, STICKER_MOVED } from "@nawah/contracts"
import {
  applyLive,
  draftOfMessage,
  overLimit,
  pushRecent,
  resolveStickers,
  spansOf,
  stickerLibrary,
} from "@nawah/client"
import { One } from "one"
import { openThread } from "../../../app/nav.ts"
import { getUi, openSheet, setUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { useToast } from "../../../ui/index.ts"
import { reloadStickers, replyTo } from "../composer/send.ts"
import { usedSticker } from "../../stickers/actions.ts"
import { showMessage } from "./dom.ts"

export type Pane = "main" | "thread"

/** The composer a reply to `m` goes in: its thread's when shown in a thread pane, else the main one. */
export const replyKey = (m: Message, inThread: boolean) =>
  inThread ? `t:${m.threadRootId ?? m.id}` : (m.conversationId as string)

/** My message as the edit form starts: its stickers as `:name:`, which stay the same stickers on Save. */
export const editingOf = (m: Message) => {
  const { text, picks } = draftOfMessage(m)
  return { messageId: m.id as string, body: text, picks }
}

export const useMessageActions = () => {
  const session = useSession()
  const toast = useToast()
  const fail = (e: unknown) => toast(e instanceof Error ? e.message : t("common.error"))
  const upsert = (message: Message) =>
    session.update((s) =>
      applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
    )
  const decided = (approval: Approval) =>
    session.update((s) => ({ ...s, approvals: { ...s.approvals, [approval.id]: approval } }))
  return {
    /** `picked`: from the full emoji set, so it joins Recent as in the composer. */
    react: (messageId: string, emoji: string, on: boolean, picked = false) => {
      if (picked) setUi((u) => ({ recentEmoji: pushRecent(u.recentEmoji, emoji) }))
      session.call("messages.react", { messageId: messageId as never, emoji, on }).then(upsert, fail)
    },
    /** A sticker reaction: a kind of its own, with the sticker's emoji for older apps. `picked`: from the panel. */
    reactSticker: (messageId: string, sticker: Sticker, on: boolean, picked = false) => {
      if (picked) usedSticker(sticker.id)
      session
        .call("messages.react", { messageId: messageId as never, emoji: sticker.tags[0]!, on, stickerId: sticker.id })
        .then(upsert, fail)
    },
    /** The pack a sticker is from, in its sheet. */
    openSticker: (sticker: Sticker) => openSheet({ _tag: "StickerPack", packId: sticker.packId, sticker }),
    reply: (m: Message, inThread: boolean) => replyTo(replyKey(m, inThread), m.id),
    openThread: (rootId: string) => openThread(rootId),
    copy: (text: string) =>
      One.Clipboard.setString(text).then(
        (ok) => toast(ok === false ? t("copyFailed") : t("common.copied")),
        () => toast(t("copyFailed")),
      ),
    forward: (ids: ReadonlyArray<string>) => openSheet({ _tag: "Forward", ids }),
    select: (m: Message, pane: Pane) =>
      setUi({
        selecting: { pane, where: pane === "thread" ? (m.threadRootId ?? m.id) : m.conversationId, ids: [m.id] },
      }),
    toggleSelected: (messageId: string) =>
      setUi((u) =>
        u.selecting
          ? {
              selecting: {
                ...u.selecting,
                ids: u.selecting.ids.includes(messageId)
                  ? u.selecting.ids.filter((id) => id !== messageId)
                  : [...u.selecting.ids, messageId],
              },
            }
          : {},
      ),
    edit: (m: Message) => setUi({ editing: editingOf(m) }),
    changeEdit: (body: string) => setUi((u) => ({ editing: u.editing ? { ...u.editing, body } : null })),
    cancelEdit: () => setUi({ editing: null }),
    saveEdit: () => {
      const e = getUi().editing
      if (!e) return
      const { body, stickers } = resolveStickers(e.body, e.picks, stickerLibrary(session.getState().store))
      if (body === "" || overLimit(body)) return
      setUi({ editing: null })
      session
        .call("messages.edit", {
          messageId: e.messageId as never,
          body,
          // Also when empty: without it the server takes this for an older app, and keeps the old stickers it can.
          stickers: spansOf(stickers),
        })
        .then(upsert, (err) => {
          setUi({ editing: e })
          if (err.message !== STICKER_MOVED) return fail(err)
          // Its owner changed the emoji: with the stickers loaded again, saving once more works.
          const used = stickers.map((s) => s.sticker)
          void reloadStickers(session, used).then(
            (fresh) =>
              setUi((u) => {
                if (u.editing?.messageId !== e.messageId) return {}
                const picks = Object.entries(u.editing.picks).map(
                  ([name, s]) => [name, fresh.find((x) => x.id === s.id) ?? s] as const,
                )
                return { editing: { ...u.editing, picks: Object.fromEntries(picks) } }
              }),
            () => {},
          )
          toast(t("stickers.moved"))
        })
    },
    /** Telegram's "Remove preview" on my own message: gone for everyone. */
    removeLinkPreview: (messageId: string) =>
      void session.call("messages.removeLinkPreview", { messageId: messageId as never }).then(upsert, fail),
    delete: (messageId: string) => session.call("messages.delete", { messageId: messageId as never }).catch(fail),
    profile: (id: string) => openSheet({ _tag: "Profile", id }),
    showMessage,
    openPage: (messageId: string, title: string) => openSheet({ _tag: "HtmlPage", messageId, title }),
    readBy: (messageId: string) => session.call("messages.receipts", { messageId: messageId as never }),
    decide: (approvalId: string, decision: ApprovalDecision) =>
      session.call("approvals.decide", { approvalId: approvalId as never, decision }).then(decided, fail),
    answer: (approvalId: string, answers: Parameters<typeof session.call<"approvals.answer">>[1]["answers"]) =>
      session.call("approvals.answer", { approvalId: approvalId as never, answers }).then(decided, fail),
  }
}

export type MessageActions = ReturnType<typeof useMessageActions>
