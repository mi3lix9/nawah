// The top bar of a Room, a Group with one Room, or a chat with a person. A Bot chat's is BotChatHeader (bot/chat.tsx).
import {
  can,
  type ConversationView,
  customOf,
  ownerRing,
  presenceOf,
  sameId,
  shownName,
  statusWords,
} from "@nawah/client"
import { useRef } from "react"
import { useLayout } from "../../app/layout.ts"
import { closeSide, openGroupSettings, openSide, useAddress } from "../../app/nav.ts"
import { threadName } from "../../app/select.ts"
import { useShell } from "../../app/shellContext.ts"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { IconButton, Menu, type MenuItem } from "../../ui/index.ts"
import { useFolderActions } from "../folders/actions.ts"
import { chatFolderItems, pickChatFolderItem } from "../folders/chatMenu.ts"
import { openAccount } from "../settings/AccountSheet.tsx"
import { GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"
import { Ringed } from "../stories/parts.tsx"
import { findRoot } from "../thread/load.ts"
import { useFreshThreads } from "../thread/threads.tsx"
import { useTypingWords } from "./message/typing.ts"
import { PinLine } from "./pins/Pins.tsx"
import { togglePins } from "./pins/actions.ts"
import { openSearch } from "./Search.tsx"
import { BackPill, ChatTitle, RoomGlyph, TopBar } from "./topbar.tsx"

/** The open Thread's name, or null when none is open. */
export const useOpenThreadName = () => {
  const { store } = useSessionState()
  const rootId = useUi((u) => u.threadRootId)
  if (rootId === null) return null
  const root = findRoot(store, rootId)
  return (root && threadName(root)) || t("title.thread")
}

/** Shows or hides who is in a Room: beside the conversation when it fits, and then kept open, else over it. */
const useMembersToggle = () => {
  const { canDock } = useShell()
  const { side } = useAddress()
  const docked = useUi((u) => u.membersOpen) && canDock
  return () => {
    if (side?._tag === "members") {
      // Opened over the conversation, they may have found room beside it since: closed is closed there too.
      if (canDock) setUi({ membersOpen: false })
      return closeSide()
    }
    if (!canDock) return openSide({ _tag: "members" })
    if (side !== null) closeSide()
    setUi({ membersOpen: side !== null || !docked, memberCard: null })
  }
}

/** Everything else about this chat, with words. */
const ChatMenu = ({
  view,
  settings,
}: {
  view: ConversationView
  settings: MenuItem & { readonly run: () => void }
}) => {
  const { store } = useSessionState()
  const c = view.conversation
  const fresh = useFreshThreads(c.id)
  const folders = useFolderActions()
  const members = useMembersToggle()
  const { listShown } = useShell()
  const box = useRef<HTMLSpanElement>(null)
  const room = c.kind === "room"
  const group = c.groupId ? store.groups[c.groupId] : undefined
  const forum = group?.rooms.find((r) => r.room.conversationId === c.id)?.room.kind === "forum"
  const now = Date.now()
  // Mute, pin and Folders are the chat list's; a Room of several is not a row there.
  const row = store.home.find((r) =>
    r.type === "group" ? r.singleRoomConversationId === c.id : r.conversation.id === c.id,
  )
  const other = view.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
  const items = (
    [
      forum || c.request
        ? null
        : {
            value: "threads",
            label: fresh ? `${t("threads.title")} · ${t("common.unread")}` : t("threads.title"),
            icon: "thread",
          },
      forum || c.request ? null : { value: "pins", label: t("talk.pinnedMessages"), icon: "pin" },
      room
        ? {
            value: "members",
            label: t("members.toggle", { count: view.members.people.length + view.members.bots.length }),
            icon: "users",
          }
        : null,
      forum || c.request ? null : { value: "select", label: t("talk.selectMessages"), icon: "check" },
      { value: "search", label: t("search.chat"), icon: "search" },
      ...(row ? chatFolderItems(store, row, null, now).map((i, n) => (n === 0 ? { ...i, separated: true } : i)) : []),
      { ...settings, separated: true },
      // My photo leads there wherever it is on screen.
      listShown ? null : { value: "account", label: t("account.title"), icon: "user" },
      !room && other ? { value: "block", label: t("blocked.block"), icon: "ban", danger: true, separated: true } : null,
    ] satisfies ReadonlyArray<MenuItem | null>
  ).filter((i) => i !== null)
  return (
    <span ref={box} className="relative inline-flex">
      <Menu
        label={t("talk.chatMenu")}
        items={items}
        onPick={(v) => {
          if (row && pickChatFolderItem(v, { store, row, folderId: null, now, act: folders })) return
          switch (v) {
            case "threads":
              return openSide({ _tag: "threads" })
            case "pins":
              return togglePins(null)
            case "members":
              return members()
            case "select":
              return setUi({ selecting: { pane: "main", where: c.id, ids: [] } })
            case "search":
              return openSearch(c.id)
            case "account":
              return openAccount(box.current)
            case "block":
              return other
                ? openSheet({
                    _tag: "ConfirmBlock",
                    personId: other.person.id,
                    name: shownName(other.person),
                    block: true,
                  })
                : undefined
            default:
              return settings.run()
          }
        }}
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
    </span>
  )
}

export const ConversationHeader = ({ view }: { view: ConversationView }) => {
  const { store } = useSessionState()
  const short = useLayout().size === "short"
  const c = view.conversation
  const typing = useTypingWords(c.id)
  // A low window keeps its height for the messages: Pinned messages are in the menu.
  const pin = short ? undefined : <PinLine conversationId={c.id} threadRootId={null} />
  if (c.kind === "room") {
    const group = c.groupId ? store.groups[c.groupId] : undefined
    const room = group?.rooms.find((r) => r.room.conversationId === c.id)?.room
    const single = group?.rooms.length === 1
    const mayRoom = group && (can(group.myPermissions, "ManageRooms") || can(group.myPermissions, "ManageRoles"))
    // A Room's name opens its settings (admins) or the Group's (members); one alone is its Group.
    const ofRoom = room && !single && mayRoom
    const open = () =>
      group && (ofRoom ? openGroupSettings(group.group.id, "rooms", room.id) : openGroupSettings(group.group.id))
    const label = ofRoom ? t("roomSettings") : t("settings.title")
    const name = single && group ? group.group.name : (room?.name ?? t("room"))
    return (
      <TopBar
        back={<BackPill />}
        title={
          <ChatTitle
            avatar={
              single && group ? (
                <GroupAvatar group={group.group} size={36} />
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-accent-soft text-ink-2">
                  <RoomGlyph icon={room?.icon ?? null} kind={room?.kind} size={20} />
                </span>
              )
            }
            name={name}
            sub={
              typing ??
              (single
                ? t("group.members", { count: view.members.people.length })
                : [group?.group.name, room?.topic].filter(Boolean).join(" · "))
            }
            live={typing !== null}
            label={label}
            disabled={!group}
            onClick={open}
          />
        }
        pin={pin}
        search={{ conversationId: c.id, label: t("search.room", { room: name }) }}
        actions={<ChatMenu view={view} settings={{ value: "settings", label, icon: "gear", run: open }} />}
      />
    )
  }
  const other = view.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
  const presence = other ? presenceOf(store, other) : "offline"
  const custom = other ? customOf(store, other) : null
  const profile = () => other && openSheet({ _tag: "Profile", id: other.person.id })
  return (
    <TopBar
      back={<BackPill />}
      title={
        <ChatTitle
          avatar={
            other ? (
              <Ringed
                tone={ownerRing(store, other.person.id, Date.now())}
                size={36}
                render={(size) => (
                  <PersonAvatar person={other.person} size={size} {...(c.request ? {} : { dot: presence })} />
                )}
              />
            ) : null
          }
          name={other ? shownName(other.person) : t("home.chat")}
          sub={
            typing ??
            // Neither of us knows when the other is here before a request is accepted.
            (c.request && other ? `@${other.person.handle}` : null) ??
            [
              other ? statusWords(store, other, Date.now()) : null,
              custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null,
            ]
              .filter(Boolean)
              .join(" · ")
          }
          live={typing !== null}
          label={t("profile.title")}
          onClick={profile}
        />
      }
      pin={pin}
      search={{ conversationId: c.id, label: t("search.chat") }}
      actions={
        <ChatMenu
          view={view}
          settings={{ value: "profile", label: t("profile.title"), icon: "user", run: () => void profile() }}
        />
      }
    />
  )
}
