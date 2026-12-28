// Everything else about the open chat, with words: a Room's menu is the one of its row, with what only the open Room has.
// Every one ends with My account.
import {
  type ConversationView,
  type GroupView,
  homeRowRef,
  homeRowTitle,
  rowUnread,
  sameId,
  shownName,
} from "@nawah/client"
import type { HomeRow, RoomWithUnread } from "@nawah/contracts"
import { type ReactNode, useRef } from "react"
import { closeSide, openSide, useAddress } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { IconButton, Menu, type MenuItem, type MenuTitle } from "../../ui/index.ts"
import { isBotThreads } from "../bot/mode.ts"
import { useFolderActions } from "../folders/actions.ts"
import { chatFolderItems, pickChatFolderItem } from "../folders/chatMenu.ts"
import { useRoomMenu } from "../group/RoomMenu.tsx"
import { openAccount } from "../settings/AccountSheet.tsx"
import { BotAvatar, GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"
import { hrefOf } from "../shell/ChatRow.tsx"
import { openFindIn } from "../shell/findState.ts"
import { pickNotify } from "../shell/notifyMenu.ts"
import { useRowActions } from "../shell/rowActions.ts"
import { useFreshThreads } from "../thread/threads.tsx"
import { togglePins } from "./pins/actions.ts"

/** Shows or hides the details of a chat. A Room's stay open beside it when they fit, until they are closed. */
export const useDetails = (room: boolean) => {
  const { canDock } = useShell()
  const { side } = useAddress()
  const docks = room && canDock
  const docked = useUi((u) => u.membersOpen) && docks
  return () => {
    if (side?._tag === "members") {
      // Opened over the conversation, they may have found room beside it since: closed is closed there too.
      if (docks) setUi({ membersOpen: false })
      return closeSide()
    }
    if (!docks) return openSide({ _tag: "members" })
    if (side !== null) closeSide()
    setUi({ membersOpen: side !== null || !docked, memberCard: null })
  }
}

type Items = ReadonlyArray<MenuItem | null | false>
const card = (items: Items): Array<MenuItem> =>
  items.filter((i): i is MenuItem => Boolean(i)).map((i, n) => (n === 0 ? { ...i, separated: true } : i))

/** What is in this chat, and what is done with its messages. */
const useInChat = (conversationId: string, o: { readonly paged: boolean; readonly room: boolean }) => {
  const details = useDetails(o.room)
  const messages = !o.paged
  return {
    threads: messages && { value: "threads", label: t("threads.title"), icon: "thread" as const },
    pins: messages && { value: "pins", label: t("talk.pinnedMessages"), icon: "pin" as const },
    select: messages && { value: "select", label: t("talk.selectMessages"), icon: "check" as const },
    search: { value: "search", label: t("talk.search"), icon: "search" as const },
    media: { value: "media", label: t("media.shared"), icon: "image" as const, leads: true },
    details,
    pick: (v: string) => {
      if (v === "threads") openSide({ _tag: "threads" })
      else if (v === "pins") togglePins(null)
      else if (v === "select") setUi({ selecting: { pane: "main", where: conversationId, ids: [] } })
      else if (v === "search") openFindIn(conversationId)
      else if (v === "media") openSide({ _tag: "media" })
      else if (v === "details") details()
      else return false
      return true
    },
  }
}

/** The button, with a dot when a Thread has something new; and My account at the end of its menu. */
const More = ({
  title,
  items,
  fresh,
  onPick,
  children,
}: {
  title: MenuTitle | undefined
  items: Items
  fresh: boolean
  onPick: (value: string) => void
  children?: ReactNode
}) => {
  const me = useSessionState().store.me?.person
  const box = useRef<HTMLSpanElement>(null)
  const account: Items = me
    ? [
        {
          value: "account",
          label: t("account.title"),
          sub: t("talk.accountSub"),
          lead: <PersonAvatar person={me} size={28} />,
          leads: true,
          separated: true,
        },
      ]
    : []
  return (
    <span ref={box} className="relative inline-flex">
      <Menu
        label={t("talk.chatMenu")}
        title={title}
        items={[...items, ...account].filter((i): i is MenuItem => Boolean(i))}
        onPick={(v) => (v === "account" ? openAccount(box.current) : onPick(v))}
        trigger={
          <IconButton
            label={fresh ? `${t("talk.chatMenu")}, ${t("threads.title")}: ${t("common.unread")}` : t("talk.chatMenu")}
            icon="more"
            className="text-ink"
          />
        }
      />
      {fresh ? (
        <span aria-hidden="true" className="pointer-events-none absolute end-2 top-2 h-2 w-2 rounded-pill bg-accent" />
      ) : null}
      {children}
    </span>
  )
}

/** The menu of a Room of several. */
export const RoomChatMenu = ({ view, r }: { view: GroupView; r: RoomWithUnread }) => {
  const id = r.room.conversationId as string
  const paged = r.room.kind === "forum"
  const menu = useRoomMenu(view, r, true)
  const inChat = useInChat(id, { paged, room: true })
  const fresh = useFreshThreads(id) && !paged
  return (
    <More
      title={menu.title}
      fresh={fresh}
      items={[
        ...menu.first,
        ...card([
          inChat.threads && { ...inChat.threads, ...(fresh ? { sub: t("common.unread") } : {}) },
          inChat.pins,
          inChat.select,
          // A forum's page is its Posts: what can be found in them is behind Search.
          paged && inChat.search,
          { ...inChat.media, leads: false },
          { value: "details", label: t("talk.whoRoom"), icon: "users" },
        ]),
        ...menu.admin,
        ...menu.remove,
      ]}
      onPick={(v) => void (inChat.pick(v) || menu.pick(v))}
    >
      {menu.sheets}
    </More>
  )
}

const SmallPhoto = ({ row }: { row: HomeRow }) => {
  const me = useSessionState().store.me?.person.id
  if (row.type === "group") return <GroupAvatar group={row.group} size={28} />
  const bot = row.conversation.kind === "bot-chat" ? row.members.bots[0] : undefined
  if (bot) return <BotAvatar bot={bot.bot} size={28} />
  const other = row.members.people.find((p) => !sameId(p.person.id, me))
  return other ? <PersonAvatar person={other.person} size={28} /> : null
}

/** The menu of a chat that is a row in the list: with a person, with a Bot, or a Group with one Room. */
export const ChatMenu = ({
  view,
  settings,
}: {
  view: ConversationView
  settings: MenuItem & { readonly run: () => void }
}) => {
  const { store } = useSessionState()
  const c = view.conversation
  const folders = useFolderActions()
  const act = useRowActions()
  const now = Date.now()
  const room = c.kind === "room"
  const forum =
    c.groupId !== null &&
    store.groups[c.groupId]?.rooms.find((r) => r.room.conversationId === c.id)?.room.kind === "forum"
  // Its page is a list of Posts, or one Thread of a Bot, with a way to the others: nothing to pin or select in it.
  const threads = !forum && !isBotThreads(store, c.id)
  const paged = !threads || Boolean(c.request)
  const inChat = useInChat(c.id, { paged, room })
  const fresh = useFreshThreads(c.id) && threads
  const row = store.home.find((r) =>
    r.type === "group" ? r.singleRoomConversationId === c.id : r.conversation.id === c.id,
  )
  const other = view.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
  return (
    <More
      title={row ? { lead: <SmallPhoto row={row} />, name: homeRowTitle(row) } : undefined}
      fresh={fresh}
      items={[
        inChat.threads && { ...inChat.threads, ...(fresh ? { sub: t("common.unread") } : {}) },
        inChat.pins,
        inChat.select,
        inChat.search,
        inChat.media,
        room && { value: "details", label: t("talk.whoGroup"), icon: "users" },
        ...(row
          ? card([
              rowUnread(row) && { value: "read", label: t("ctx.markRead"), icon: "checkCheck" },
              ...chatFolderItems(store, row, null, now),
              { value: "copy", label: t("ctx.copyLink"), icon: "link" },
            ])
          : []),
        { ...settings, separated: true },
        c.kind === "chat" && other
          ? { value: "block", label: t("blocked.block"), icon: "ban", danger: true, separated: true }
          : null,
      ]}
      onPick={(v) => {
        if (inChat.pick(v)) return
        if (row) {
          if (pickNotify(v, homeRowRef(row), { mute: act.muteOne, level: act.level })) return
          if (pickChatFolderItem(v, { store, row, folderId: null, now, act: folders })) return
          if (v === "read") return act.markRead([row])
          if (v === "copy") return act.copyLink(hrefOf(row))
        }
        if (v !== "block") return settings.run()
        if (other)
          openSheet({ _tag: "ConfirmBlock", personId: other.person.id, name: shownName(other.person), block: true })
      }}
    />
  )
}
