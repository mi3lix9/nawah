// What can be done to chats from the list, one or several at once. What reverses offers Undo.
import {
  applyGroupGet,
  homeRowRef,
  homeRowKey,
  isPinned,
  markConversationRead,
  type MuteFor,
  muteUntil,
  rowMuted,
  rowUnread,
} from "@nawah/client"
import type { ChatRef, HomeRow, NotifyLevel } from "@nawah/contracts"
import { One } from "one"
import { goHome } from "../../app/nav.ts"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { knownSeq, useFolderActions } from "../folders/actions.ts"
import { levelOf, muteOf, withLevel, withMute } from "./levels.ts"
import { absoluteHref } from "./platform.ts"

const ALL = 2_147_483_647

export const useRowActions = () => {
  const session = useSession()
  const toast = useToast()
  const folders = useFolderActions()
  const fail = (e: Error) => void toast(e.message)
  const store = () => session.getState().store

  /** The conversations with something unread in these rows. A Group's are only known from its view. */
  const unreadOf = async (rows: ReadonlyArray<HomeRow>) => {
    const ids = await Promise.all(
      rows.filter(rowUnread).map(async (row) => {
        if (row.type === "conversation") return [row.conversation.id as string]
        const view = await session.call("groups.get", { groupId: row.group.id })
        session.update((s) => ({ ...s, groups: { ...s.groups, [view.group.id]: view } }))
        return view.rooms.filter((r) => r.unread).map((r) => r.room.conversationId as string)
      }),
    )
    return ids.flat()
  }
  const markRead = (rows: ReadonlyArray<HomeRow>) =>
    unreadOf(rows).then((ids) => {
      session.update((s) => ids.reduce((acc, id) => markConversationRead(acc, id, knownSeq(acc, id)), s))
      return Promise.all(
        ids.map((id) => session.call("conversations.markRead", { conversationId: id as never, seq: ALL })),
      )
    }, fail)

  const pin = async (rows: ReadonlyArray<HomeRow>, folderId: string | null, on: boolean) => {
    // One after another: each answer is the whole order.
    for (const r of rows) await folders.pin(folderId, homeRowRef(r), on)
  }
  /** Mutes a chat, a Group or a Room, here at once; a failure puts it back. */
  const mute = (chat: ChatRef, choice: MuteFor | null) => {
    const before = store()
    session.update((s) => withMute(s, chat, choice === null ? null : muteUntil(choice, Date.now())))
    return session
      .call("chats.mute", { chat, until: choice === null ? null : muteUntil(choice, Date.now()) })
      .then(() => true)
      .catch((e: Error) => {
        session.update((s) => withMute(s, chat, muteOf(before, chat)))
        fail(e)
        return false
      })
  }
  return {
    muteOne: (chat: ChatRef, choice: MuteFor | null) => {
      void mute(chat, choice).then((ok) => {
        if (ok && choice !== null)
          toast(t("list.muted", { count: 1 }), { label: t("mute.unmute"), onClick: () => void mute(chat, null) })
      })
    },
    level: (chat: ChatRef, level: NotifyLevel | null) => {
      const before = levelOf(store(), chat)
      session.update((s) => withLevel(s, chat, level))
      session.call("chats.setLevel", { chat, level }).catch((e: Error) => {
        session.update((s) => withLevel(s, chat, before))
        fail(e)
      })
    },
    markRead: (rows: ReadonlyArray<HomeRow>) => void markRead(rows).catch(fail),
    pin: (rows: ReadonlyArray<HomeRow>, folderId: string | null, on: boolean) => {
      const change = rows.filter((r) => isPinned(store(), folderId, homeRowRef(r)) !== on)
      void pin(change, folderId, on)
    },
    mute: (rows: ReadonlyArray<HomeRow>, choice: MuteFor | null) => {
      const now = Date.now()
      const change = rows.filter((r) => choice !== null || rowMuted(r, now))
      for (const r of change) void mute(homeRowRef(r), choice)
      if (choice !== null && change.length > 0)
        toast(t("list.muted", { count: change.length }), {
          label: t("mute.unmute"),
          onClick: () => change.forEach((r) => void mute(homeRowRef(r), null)),
        })
    },
    copyLink: (href: string) =>
      void One.Clipboard.setString(absoluteHref(href)).then((ok) => toast(ok ? t("common.copied") : t("copyFailed"))),
    leave: (groupId: string) =>
      void session
        .call("groups.leave", { groupId: groupId as never })
        .then(goHome)
        .catch(fail),
    /** Offline it stays unknown: the menu shows what it can. */
    loadGroup: (groupId: string) =>
      void session
        .call("groups.get", { groupId: groupId as never })
        .then((view) => session.update((s) => applyGroupGet(s, view)))
        .catch(() => {}),
    select: (row: HomeRow | null) => setUi({ picking: row ? [homeRowKey(row)] : [] }),
  }
}
export type RowActions = ReturnType<typeof useRowActions>
