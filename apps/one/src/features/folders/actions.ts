// Folder, pin and mute calls. Each answer is applied at once; FoldersChanged and HomeRowUpserted then keep every
// device in step. Failures show as a toast with the server's words.
import {
  applyFolder,
  applyGroupGet,
  folderRows,
  applyFolders,
  cleanDraft,
  dropFolder,
  markConversationRead,
  moveItem,
  muteUntil,
  type MuteFor,
  pinsOf,
  reorderFolders,
  homeRowRef,
  setRowMuted,
  type Store,
  unreadConversationIds,
} from "@nawah/client"
import { type ChatRef, type FolderDraft, MAX_PINNED, sameChat } from "@nawah/contracts"
import { getUi, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { inStore, saveInTurn } from "../../session/saveInTurn.ts"
import { useToast } from "../../ui/index.ts"

export const useFolderActions = () => {
  const session = useSession()
  const toast = useToast()
  /** Toasts the failure; the promise then resolves to undefined. */
  const fail = (e: Error): undefined => {
    toast(e.message)
    return undefined
  }
  const store = () => session.getState().store
  return {
    save: (folderId: string | null, draft: FolderDraft) =>
      (folderId === null
        ? session.call("folders.create", { draft: cleanDraft(draft) })
        : session.call("folders.update", { id: folderId as never, draft: cleanDraft(draft) })
      ).then((f) => {
        session.update((s) => applyFolder(s, f))
        return f
      }, fail),
    remove: (folderId: string) =>
      session.call("folders.delete", { id: folderId as never }).then(() => {
        session.update((s) => dropFolder(s, folderId))
        if (getUi().folderId === folderId) setUi({ folderId: null })
        toast(t("folders.deleted"))
      }, fail),
    /** Moves one; the others may be moving too. */
    move: (folderId: string, to: number) =>
      saveInTurn(
        inStore<ReadonlyArray<string>>(
          session,
          "folderOrder",
          (s) => s.folders.folders.map((f) => f.id),
          reorderFolders,
        ),
        (ids) => (ids.includes(folderId) ? moveItem(ids, ids.indexOf(folderId), to) : undefined),
        (ids) => session.call("folders.reorder", { ids: ids as never }).then(() => ids),
      ).catch(fail),
    setChat: (folderId: string, chat: ChatRef, member: boolean) =>
      session.call("folders.setChat", { id: folderId as never, chat, member }).then((f) => {
        session.update((s) => applyFolder(s, f))
        if (member) toast(t("folders.added", { name: f.name }))
      }, fail),
    pin: (folderId: string | null, chat: ChatRef, pinned: boolean) => {
      if (pinned && folderId === null && pinsOf(store(), null).length >= MAX_PINNED) {
        toast(t("folders.pinLimit", { max: MAX_PINNED }))
        return Promise.resolve()
      }
      return session
        .call("folders.pin", { folderId: folderId as never, chat, pinned })
        .then((state) => session.update((s) => applyFolders(s, state)), fail)
    },
    reorderPins: (folderId: string | null, chats: ReadonlyArray<ChatRef>) =>
      session
        .call("folders.reorderPins", { folderId: folderId as never, chats })
        .then((state) => session.update((s) => applyFolders(s, state)), fail),
    mute: (chat: ChatRef, choice: MuteFor | null) => {
      const until = choice === null ? null : muteUntil(choice, Date.now())
      const before = store().home.find((r) => sameChat(homeRowRef(r), chat))?.mutedUntil
      session.update((s) => setRowMuted(s, chat, until))
      return session.call("chats.mute", { chat, until }).catch((e: Error) => {
        session.update((s) => setRowMuted(s, chat, before ?? null))
        fail(e)
      })
    },
    /** Reads every unread chat of the folder (All chats: null), here at once and then on the server. */
    markAllRead: async (folderId: string | null) => {
      // A Group's unread rooms are only known from its view: load every unread Group of the folder first, so one
      // that was never opened (or changed since) still gets all its rooms read.
      const groups = folderRows(store(), folderId, Date.now()).flatMap(({ row }) =>
        row.type === "group" && row.unreadRooms > 0 ? [row.group.id] : [],
      )
      const views = await Promise.all(
        groups.map((groupId) => session.call("groups.get", { groupId: groupId as never }).catch(() => null)),
      )
      session.update((s) => views.reduce((acc, v) => (v ? applyGroupGet(acc, v) : acc), s))
      const ids = unreadConversationIds(store(), folderId, Date.now())
      session.update((s) => ids.reduce((acc, id) => markConversationRead(acc, id, knownSeq(acc, id)), s))
      return Promise.all(
        ids.map((conversationId) =>
          session.call("conversations.markRead", { conversationId: conversationId as never, seq: 2_147_483_647 }),
        ),
      ).catch(fail)
    },
  }
}

/** The newest seq this device knows in a conversation (what "read" covers here; the server reads all). */
export const knownSeq = (s: Store, conversationId: string) => {
  const row = s.home.find((r) => r.type === "conversation" && r.conversation.id === conversationId)
  return Math.max(
    s.conversations[conversationId]?.lastReadSeq ?? 0,
    s.messages[conversationId]?.at(-1)?.seq ?? 0,
    row?.type === "conversation" ? (row.lastMessage?.seq ?? 0) : 0,
  )
}
