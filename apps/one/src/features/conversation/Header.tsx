// Port of ConversationHeader (apps/web/src/features/conversation/view.ts) and MembersButton (members.ts): a room's,
// a one-room Group's or a person's top bar. A Bot chat's is BotChatHeader (features/bot/chat.tsx).
import {
  can,
  customOf,
  type ConversationView,
  presenceOf,
  presenceWords,
  sameId,
  shownName,
  statusWords,
} from "@nawah/client"
import { useMembersFit } from "./MembersPanel.tsx"
import { groupHref } from "../../app/nav.ts"
import { threadName } from "../../app/select.ts"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon } from "../../ui/index.ts"
import { findRoot } from "../thread/actions.ts"
import { ThreadsControl } from "../thread/threads.tsx"
import { GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"
import { SearchField } from "./Search.tsx"
import { BackPill, ChatTitle, RoomGlyph, ThreadCrumb, TopBar } from "./topbar.tsx"

/** The open thread's name, or null when none is open. */
export const useOpenThreadName = () => {
  const { store } = useSessionState()
  const rootId = useUi((u) => u.threadRootId)
  if (rootId === null) return null
  const root = findRoot(store, rootId)
  return (root && threadName(root)) || t("title.thread")
}

/** The top bar's Members toggle (a Room's), with the head count so it says something before it's opened. */
export const MembersButton = ({ view }: { view: ConversationView }) => {
  const fit = useMembersFit()
  const open = useUi((u) => (!fit ? u.membersPeek : u.membersOpen && u.threadRootId === null))
  if (view.conversation.kind !== "room") return null
  const count = view.members.people.length + view.members.bots.length
  return (
    <button
      type="button"
      aria-pressed={open}
      aria-label={t("members.toggle", { count })}
      data-members-toggle=""
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)]",
        open && "bg-[var(--hover)] text-[var(--ink)]",
      )}
      onClick={() =>
        setUi((u) =>
          !fit
            ? { membersPeek: !u.membersPeek, memberCard: null }
            : {
                membersOpen: u.threadRootId !== null || !u.membersOpen,
                threadRootId: null,
                threadRename: null,
                memberCard: null,
              },
        )
      }
    >
      <Icon name="users" size={18} />
      <span className="tabular-nums">{count.toLocaleString()}</span>
    </button>
  )
}

export const ConversationHeader = ({ view }: { view: ConversationView }) => {
  const { store } = useSessionState()
  const crumb = useOpenThreadName()
  const c = view.conversation
  if (c.kind === "room") {
    const group = c.groupId ? store.groups[c.groupId] : undefined
    const room = group?.rooms.find((r) => r.room.conversationId === c.id)?.room
    const single = group?.rooms.length === 1
    const search = <SearchField conversationId={c.id} label={t("search.room", { room: room?.name ?? "" })} />
    return (
      <TopBar
        back={<BackPill {...(single || !group ? {} : { href: groupHref(group.group.id) })} />}
        title={
          // A one-room Group has no rooms sidebar, so its name here opens Group settings.
          single && group ? (
            <ChatTitle
              avatar={<GroupAvatar group={group.group} size={40} />}
              name={group.group.name}
              after={<ThreadCrumb name={crumb} />}
              sub={t("group.members", { count: view.members.people.length })}
              label={t("settings.title")}
              onClick={() => openSheet({ _tag: "GroupSettings", groupId: group.group.id })}
            />
          ) : (
            // The room's title opens its settings (admins) or the Group's (members), Telegram-style.
            <button
              type="button"
              disabled={!group}
              className="-my-1 -ms-1 flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 ps-1 text-start hover:bg-[var(--hover)] max-md:gap-2"
              onClick={() =>
                group &&
                openSheet(
                  room && (can(group.myPermissions, "ManageRooms") || can(group.myPermissions, "ManageRoles"))
                    ? { _tag: "RoomSettings", groupId: group.group.id, roomId: room.id, fromGroup: false }
                    : { _tag: "GroupSettings", groupId: group.group.id },
                )
              }
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--muted)]">
                <RoomGlyph icon={room?.icon ?? null} size={20} />
              </span>
              <span className="min-w-0">
                <span data-crumbs="" className="flex min-w-0 items-center gap-1 text-[17px] font-semibold">
                  <span dir="auto" className="truncate">
                    {room?.name ?? t("room")}
                  </span>
                </span>
                <span dir="auto" className="block truncate text-xs text-[var(--muted)]">
                  {[group?.group.name, room?.topic].filter(Boolean).join(" · ")}
                </span>
              </span>
            </button>
          )
        }
        // Top bar controls, in order: Threads, Members, then Search.
        actions={
          <>
            <ThreadsControl conversationId={c.id} roomName={room?.name ?? null} />
            <MembersButton view={view} />
            {search}
          </>
        }
      />
    )
  }
  const other = view.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
  const presence = other ? presenceOf(store, other) : "offline"
  const custom = other ? customOf(store, other) : null
  return (
    <TopBar
      back={<BackPill />}
      title={
        <ChatTitle
          avatar={other ? <PersonAvatar person={other.person} size={40} dot={presence} /> : null}
          name={other ? shownName(other.person) : t("home.chat")}
          sub={[
            other ? statusWords(store, other, Date.now()) : presenceWords(presence),
            custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          label={t("profile.title")}
          onClick={() => other && openSheet({ _tag: "Profile", id: other.person.id })}
        />
      }
      actions={
        <>
          <ThreadsControl conversationId={c.id} roomName={null} />
          <SearchField conversationId={c.id} label={t("search.chat")} />
        </>
      }
    />
  )
}
