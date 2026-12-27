// What a message can do.
import { type Approval, type ApprovalDecision, type Message, type Sticker, STICKER_MOVED } from "@nawah/contracts"
import {
  applyLive,
  chunks,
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
import { editKey, focusComposer, reloadStickers, replyTo, threadKey } from "../composer/send.ts"
import { leftComposer } from "../composer/touch" // no extension: the platform file wins
import { usedSticker } from "../../stickers/actions.ts"
import { jumpToQuoted } from "../jump.ts"
import type { Where } from "../reveal.ts"

export type Pane = Where

/** The composer a reply to `m` goes in: its Thread's when shown in a Thread, else the chat's. */
export const composerKey = (m: Message, inThread: boolean) =>
  inThread ? threadKey(m.threadRootId ?? m.id) : (m.conversationId as string)

/** Puts my message in the composer under `key` to change it: its stickers as `:name:`. What was being written there
 *  waits for its turn. */
export const startEdit = (m: Message, key: string) => {
  const { text, picks } = draftOfMessage(m)
  const edit = editKey(m.id)
  setUi((u) => ({
    editing: { messageId: m.id, key },
    drafts: { ...u.drafts, [edit]: text },
    stickerPicks: { ...u.stickerPicks, [edit]: picks },
  }))
  focusComposer(edit)
}

/** Ends an edit; the composer goes back to what was being written, and takes the focus unless I went on elsewhere. */
export const cancelEdit = () => {
  const e = getUi().editing
  if (!e) return
  setUi((u) => {
    const { [editKey(e.messageId)]: _draft, ...drafts } = u.drafts
    const { [editKey(e.messageId)]: _picks, ...stickerPicks } = u.stickerPicks
    return { editing: null, drafts, stickerPicks }
  })
  if (!leftComposer()) focusComposer(e.key)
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
    reply: (m: Message, inThread: boolean) => {
      if (getUi().editing) cancelEdit()
      replyTo(composerKey(m, inThread), m.id)
    },
    /** `write`: ready to type, for "Reply in thread". */
    openThread: (rootId: string, write = false) => {
      openThread(rootId)
      if (write) focusComposer(threadKey(rootId))
    },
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
    edit: (m: Message, inThread: boolean) => startEdit(m, composerKey(m, inThread)),
    /** Saves the edit under way. The words stay in the composer until the server has them. */
    saveEdit: () => {
      const e = getUi().editing
      if (!e) return
      const key = editKey(e.messageId)
      const draft = getUi().drafts[key] ?? ""
      const picks = getUi().stickerPicks[key] ?? {}
      const { body, stickers } = resolveStickers(draft, picks, stickerLibrary(session.getState().store))
      if (body === "" || overLimit(body)) return
      session
        .call("messages.edit", {
          messageId: e.messageId as never,
          body,
          // Also when empty: without it the server takes this for an older app, and keeps the old stickers it can.
          stickers: spansOf(stickers),
        })
        .then(
          (message) => {
            upsert(message)
            if (getUi().editing?.messageId === e.messageId) cancelEdit()
          },
          (err) => {
            if (err.message !== STICKER_MOVED) return fail(err)
            // Its owner changed the emoji: with the stickers loaded again, saving once more works.
            const used = stickers.map((s) => s.sticker)
            void reloadStickers(session, used).then(
              (fresh) =>
                setUi((u) => {
                  if (u.editing?.messageId !== e.messageId) return {}
                  const next = Object.entries(u.stickerPicks[key] ?? {}).map(
                    ([name, s]) => [name, fresh.find((x) => x.id === s.id) ?? s] as const,
                  )
                  return { stickerPicks: { ...u.stickerPicks, [key]: Object.fromEntries(next) } }
                }),
              () => {},
            )
            toast(t("stickers.moved"))
          },
        )
    },
    /** Takes the preview off my own message, for everyone. */
    removeLinkPreview: (messageId: string) =>
      void session.call("messages.removeLinkPreview", { messageId: messageId as never }).then(upsert, fail),
    /**
     * Deletes for everyone, or only for me. They leave the screen at once; the server hears of it when Undo is gone, and
     * what it refuses comes back.
     */
    remove: (ids: ReadonlyArray<string>, whom: "everyone" | "me") => {
      const back = (which: ReadonlyArray<string>) =>
        setUi((u) => ({ goneIds: u.goneIds.filter((id) => !which.includes(id)) }))
      const refused = (which: ReadonlyArray<string>) => () => {
        back(which)
        toast(t("talk.notDeleted"))
      }
      setUi((u) => ({ goneIds: [...u.goneIds, ...ids], selecting: null }))
      toast.undo(t(whom === "me" ? "talk.deletedMine" : "talk.deleted"), {
        undo: () => back(ids),
        commit: () =>
          whom === "everyone"
            ? Promise.all(
                ids.map((id) => session.call("messages.delete", { messageId: id as never }).catch(refused([id]))),
              )
            : Promise.all(
                chunks(ids).map((some) =>
                  session.call("messages.hide", { messageIds: some as never }).catch(refused(some)),
                ),
              ),
      })
    },
    /** Takes one photo or file out of my album, for everyone; the same way. */
    removeItem: (messageId: string, mediaId: string) => {
      const back = () => setUi((u) => ({ goneItems: u.goneItems.filter((id) => id !== mediaId) }))
      setUi((u) => ({ goneItems: [...u.goneItems, mediaId] }))
      toast.undo(t("talk.itemRemoved"), {
        undo: back,
        commit: () =>
          session.call("messages.deleteItem", { messageId: messageId as never, mediaId: mediaId as never }).then(
            (message) => {
              upsert(message)
              back()
            },
            () => {
              back()
              toast(t("talk.itemNotRemoved"))
            },
          ),
      })
    },
    profile: (id: string) => openSheet({ _tag: "Profile", id }),
    /** Goes to the message a quote is of, loading older ones to reach it. */
    showMessage: (messageId: string, conversationId: string, pane: Pane) =>
      jumpToQuoted(session, messageId, conversationId, pane),
    openPage: (messageId: string, title: string) => openSheet({ _tag: "HtmlPage", messageId, title }),
    decide: (approvalId: string, decision: ApprovalDecision) =>
      session.call("approvals.decide", { approvalId: approvalId as never, decision }).then(decided, fail),
    answer: (approvalId: string, answers: Parameters<typeof session.call<"approvals.answer">>[1]["answers"]) =>
      session.call("approvals.answer", { approvalId: approvalId as never, answers }).then(decided, fail),
  }
}

export type MessageActions = ReturnType<typeof useMessageActions>
