// What can be done to chats from the list, one or several at once. What reverses offers Undo.
import {
  homeRowRef,
  homeRowKey,
  isPinned,
  markConversationRead,
  type MuteFor,
  rowMuted,
  rowUnread,
} from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"
import { One } from "one"
import { goHome } from "../../app/nav.ts"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { knownSeq, useFolderActions } from "../folders/actions.ts"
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
  return {
    markRead: (rows: ReadonlyArray<HomeRow>) => void markRead(rows).catch(fail),
    pin: (rows: ReadonlyArray<HomeRow>, folderId: string | null, on: boolean) => {
      const change = rows.filter((r) => isPinned(store(), folderId, homeRowRef(r)) !== on)
      void pin(change, folderId, on)
    },
    mute: (rows: ReadonlyArray<HomeRow>, choice: MuteFor | null) => {
      const now = Date.now()
      const change = rows.filter((r) => choice !== null || rowMuted(r, now))
      for (const r of change) void folders.mute(homeRowRef(r), choice)
      if (choice !== null && change.length > 0)
        toast(t("list.muted", { count: change.length }), {
          label: t("mute.unmute"),
          onClick: () => change.forEach((r) => void folders.mute(homeRowRef(r), null)),
        })
    },
    copyLink: (href: string) =>
      void One.Clipboard.setString(absoluteHref(href)).then((ok) => toast(ok ? t("common.copied") : t("copyFailed"))),
    leave: (groupId: string) =>
      void session
        .call("groups.leave", { groupId: groupId as never })
        .then(goHome)
        .catch(fail),
    select: (row: HomeRow | null) => setUi({ picking: row ? [homeRowKey(row)] : [] }),
  }
}
export type RowActions = ReturnType<typeof useRowActions>
