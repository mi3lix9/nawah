// A Group's Rooms: its name and what can be done with it at the top; then its Sections, each folding by its name, its
// Rooms and Channels with what is unread, and under a Room the open Threads I follow. Every row's menu is on its button,
// a right click and a long press.
import {
  applyGroupGet,
  can,
  type GroupView,
  loadThreadList,
  markConversationRead,
  markThreadReadLocal,
  myRoomPermissions,
  orderedRooms,
  roomLevel,
  sameId,
  setThreadSubscribed,
  threadIsUnread,
} from "@nawah/client"
import { type ChannelLink, isBotMember, type Message as ChatMessage, type RoomWithUnread } from "@nawah/contracts"
import { Link } from "one"
import { type ReactNode, useEffect, useState } from "react"
import { useLayout, useMobile } from "../../app/layout.ts"
import {
  back,
  groupChannelHref,
  navigate,
  openConversationId,
  openThread,
  roomHref,
  useAppRoute,
  withSide,
} from "../../app/nav.ts"
import { threadName } from "../../app/select.ts"
import { openSheet, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import {
  Badge,
  cn,
  Confirm,
  ContextMenu,
  type ContextMenuItem,
  Icon,
  IconButton,
  Menu,
  useToast,
  KeepLive,
} from "../../ui/index.ts"
import { pressRow, ringInside } from "../../ui/press.ts"
import { RoomGlyph } from "../group/header.tsx"
import { GroupAvatar } from "./avatars.tsx"
import { openFind } from "./findState.ts"
import { useRowActions } from "./rowActions.ts"
import { groupLevel, refOfRoom, roomCounts, roomIsMuted } from "./levels.ts"
import { notifyItems, pickNotify } from "./notifyMenu.ts"
import { RowDots } from "./RowDots.tsx"
import { Said } from "./Said.tsx"
import { SearchButton } from "./SearchButton.tsx"

const THREADS = 5
/** The page per Room: enough to say "N more" exactly up to 20. */
const THREADS_PAGE = THREADS + 21

/** Loads the followed open Threads of each Room. */
const loadThreads = (session: Session, view: GroupView) =>
  Promise.all(
    view.rooms.map((r) =>
      session
        .call("threads.inConversation", {
          conversationId: r.room.conversationId as never,
          closed: false,
          subscribed: true,
          before: null,
          limit: THREADS_PAGE,
        })
        .then((page) => session.update((s) => loadThreadList(s, r.room.conversationId, page)))
        .catch(() => {}),
    ),
  )

const items = (all: ReadonlyArray<ContextMenuItem | null>) => all.filter((i) => i !== null)

/** A row with its menu: the button for a pointer and the keyboard, a right click and a long press on the row. */
const WithMenu = ({
  label,
  of,
  all,
  onPick,
  children,
}: {
  label: string
  /** Whose menu it is. */
  of: string
  all: ReadonlyArray<ContextMenuItem>
  onPick: (value: string) => void
  children: ReactNode
}) => {
  if (all.length === 0) return <>{children}</>
  return (
    <div className="group/row relative">
      <ContextMenu label={label} items={all} className="outline-none" onPick={onPick}>
        {children}
      </ContextMenu>
      <RowDots label={label} of={of} items={() => all} onPick={onPick} />
    </div>
  )
}

const line = (active: boolean) =>
  cn(
    "mx-2 flex min-h-hit w-[calc(100%-16px)] items-center gap-3 rounded-control px-2 text-start text-name",
    active ? "bg-selected" : "hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]",
    ringInside,
  )
const slot = "flex w-6 shrink-0 items-center justify-center text-ink-2"

const RoomThreads = ({ view, r, here }: { view: GroupView; r: RoomWithUnread; here: boolean }) => {
  const { store } = useSessionState()
  const session = useSession()
  const toast = useToast()
  const current = useUi((u) => u.threadRootId)
  const all = (store.threadLists[r.room.conversationId] ?? []).filter(
    (m) => m.threadClosedAt === null && store.threadSubscribed[m.id] === true,
  )
  if (all.length === 0) return null
  const rest = all.length - THREADS
  const markRead = (rootId: string) => {
    session.update((s) => markThreadReadLocal(s, rootId))
    session.call("threads.markRead", { rootMessageId: rootId as never }).catch(() => {})
  }
  // In another Room: that Room, with the Thread beside (or over) it.
  const open = (m: ChatMessage) => {
    markRead(m.id)
    if (here) openThread(m.id)
    else void navigate(withSide(roomHref(view.group.id, r.room.id), { _tag: "thread", rootId: m.id, pins: false }))
  }
  const fail = (e: Error) => toast(e.message)
  const pick = (m: ChatMessage) => (v: string) => {
    if (v === "open") open(m)
    else if (v === "read") markRead(m.id)
    else if (v === "leave")
      session
        .call("threads.subscribe", { rootMessageId: m.id as never, on: false })
        .then(() => session.update((s) => setThreadSubscribed(s, m.id, false)))
        .catch(fail)
    else if (v === "close")
      session
        .call("threads.close", { rootMessageId: m.id as never })
        .then((msg) =>
          session.update((s) => ({
            ...s,
            threadLists: {
              ...s.threadLists,
              [msg.conversationId]: (s.threadLists[msg.conversationId] ?? []).map((x) =>
                x.id === msg.id ? { ...x, threadClosedAt: msg.threadClosedAt } : x,
              ),
            },
          })),
        )
        .catch(fail)
    else if (v === "delete") openSheet({ _tag: "DeleteThread", rootId: m.id })
  }
  const mine = (m: ChatMessage) =>
    sameId(m.authorId, store.me?.person.id) || can(myRoomPermissions(store, r.room.id), "ManageThreads")
  return (
    <ul aria-label={t("threads.of", { room: r.room.name })} className="m-0 flex list-none flex-col p-0">
      {all.slice(0, THREADS).map((m) => {
        const fresh = threadIsUnread(store, m.id)
        const name = threadName(m) || t("title.thread")
        return (
          <li key={m.id}>
            <WithMenu
              label={t("threads.menu")}
              of={name}
              all={items([
                { value: "open", label: t("ctx.open"), icon: "thread" },
                fresh ? { value: "read", label: t("ctx.markRead"), icon: "checkCheck" } : null,
                { value: "leave", label: t("threads.unfollow"), icon: "bell" },
                mine(m) ? { value: "close", label: t("threads.close"), icon: "lock", separated: true } : null,
                mine(m) ? { value: "delete", label: t("threads.delete"), icon: "trash", danger: true } : null,
              ])}
              onPick={pick(m)}
            >
              <button
                type="button"
                aria-current={current === m.id ? "true" : undefined}
                className={cn(line(current === m.id), "ps-11 text-sub", fresh ? "font-semibold" : "text-ink-2")}
                onClick={() => open(m)}
              >
                <Icon name="thread" size={18} className="shrink-0" />
                <span dir="auto" className="min-w-0 flex-1 truncate rtl:text-right ltr:text-left">
                  {name}
                </span>
                <Said words={[fresh && t("common.unread")]} />
                {fresh ? <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-pill bg-accent" /> : null}
              </button>
            </WithMenu>
          </li>
        )
      })}
      {rest > 0 ? (
        <li>
          {/* The Room's own list of Threads has them all. */}
          <button
            type="button"
            className={cn(line(false), "ps-11 text-sub text-muted")}
            onClick={() => void navigate(withSide(roomHref(view.group.id, r.room.id), { _tag: "threads" }))}
          >
            {t("threads.more", { count: all.length >= THREADS_PAGE ? `${rest}+` : rest })}
          </button>
        </li>
      ) : null}
    </ul>
  )
}

const RoomRow = ({ view, r, active }: { view: GroupView; r: RoomWithUnread; active: boolean }) => {
  const session = useSession()
  const act = useRowActions()
  const href = roomHref(view.group.id, r.room.id)
  const admin = can(view.myPermissions, "ManageRooms")
  const { name, kind, icon } = r.room
  const { store } = useSessionState()
  const now = Date.now()
  const silenced = roomIsMuted(r, now)
  const quiet = silenced || roomLevel(r.level, groupLevel(store, view.group.id)) === "nothing"
  const loud = roomCounts(store, view.group.id, r, now)
  const markRead = () => {
    const id = r.room.conversationId
    session.update((st) =>
      markConversationRead(st, id, Math.max(st.conversations[id]?.lastReadSeq ?? 0, st.messages[id]?.at(-1)?.seq ?? 0)),
    )
    session.call("conversations.markRead", { conversationId: id as never, seq: 2_147_483_647 }).catch(() => {})
  }
  const settings = { _tag: "RoomSettings", groupId: view.group.id, roomId: r.room.id, fromGroup: false } as const
  return (
    <li>
      <WithMenu
        label={t("ctx.room")}
        of={name}
        all={items([
          { value: "open", label: t("ctx.open"), icon: "hash", href },
          r.unread ? { value: "read", label: t("ctx.markRead"), icon: "checkCheck" } : null,
          ...notifyItems({ muted: silenced, level: r.level, room: true }),
          { value: "copy", label: t("ctx.copyLink"), icon: "link" },
          admin ? { value: "settings", label: t("roomSettings"), icon: "gear", separated: true } : null,
          can(view.myPermissions, "ManageRoles")
            ? { value: "permissions", label: t("perm.tab.permissions"), icon: "shield", separated: !admin }
            : null,
          admin && view.rooms.length > 1
            ? { value: "delete", label: t("deleteRoom"), icon: "trash", danger: true }
            : null,
        ])}
        onPick={(v) => {
          if (pickNotify(v, refOfRoom(r), { mute: act.muteOne, level: act.level })) return
          if (v === "read") markRead()
          else if (v === "copy") act.copyLink(href)
          else if (v === "settings") openSheet(settings)
          else if (v === "permissions") openSheet({ ...settings, tab: "permissions" })
          else if (v === "delete") openSheet({ _tag: "DeleteRoom", groupId: view.group.id, roomId: r.room.id, name })
        }}
      >
        <Link href={href as never} asChild>
          <a
            href={href}
            aria-current={active ? "page" : undefined}
            // Already open (its Group's address shows its first Room): it stays, with its "new messages" line.
            onClick={active ? (e: { preventDefault?: () => void }) => e.preventDefault?.() : undefined}
            className={cn(line(active), loud && "font-bold")}
          >
            <span className={slot}>
              <RoomGlyph icon={icon} kind={kind} size={20} />
            </span>
            <span dir="auto" className="min-w-0 flex-1 truncate rtl:text-right ltr:text-left">
              {name}
            </span>
            {quiet ? <Icon name="bellOff" size={16} className="shrink-0 text-muted" /> : null}
            <Said
              words={[quiet && t("mute.muted"), r.mentioned && t("common.mentionsYou"), r.unread && t("common.unread")]}
            />
            {r.unread || r.mentioned ? (
              <Badge
                mention={r.mentioned}
                {...(r.unread ? { count: 1 } : {})}
                tone={loud ? "accent" : "muted"}
                label=""
              />
            ) : null}
          </a>
        </Link>
      </WithMenu>
      <RoomThreads view={view} r={r} here={active} />
    </li>
  )
}

/** A Channel linked into the Group: it opens inside the Group. */
const ChannelLinkRow = ({ view, link, active }: { view: GroupView; link: ChannelLink; active: boolean }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const href = groupChannelHref(view.group.id, link.channelId)
  const unread = (store.channels[link.channelId]?.unreadPosts ?? 0) > 0
  const { name } = link.channel
  return (
    <li data-channel-link={link.channelId}>
      <WithMenu
        label={t("ctx.room")}
        of={name}
        all={items([
          { value: "open", label: t("ctx.open"), icon: "megaphone", href },
          can(view.myPermissions, "ManageRooms")
            ? { value: "unlink", label: t("channel.unlinkHere"), icon: "close", danger: true, separated: true }
            : null,
        ])}
        onPick={(v) =>
          v === "unlink"
            ? void session
                .call("channels.unlink", { channelId: link.channelId, groupId: view.group.id })
                .then(() => session.call("groups.get", { groupId: view.group.id }))
                .then((g) => session.update((st) => applyGroupGet(st, g)))
                .catch((e: Error) => toast(e.message))
            : undefined
        }
      >
        <Link href={href as never} asChild>
          <a href={href} aria-current={active ? "page" : undefined} className={cn(line(active), unread && "font-bold")}>
            <span className={slot}>
              <Icon name="megaphone" size={20} />
            </span>
            <span dir="auto" className="min-w-0 truncate">
              {name}
            </span>
            <span className="shrink-0 text-meta font-normal text-muted">{t("channel.badge")}</span>
            <Said words={[unread && t("common.unread")]} />
          </a>
        </Link>
      </WithMenu>
    </li>
  )
}

/** A heading that folds what is under it. */
export const FoldHead = ({ name, folded, toggle }: { name: string; folded: boolean; toggle: () => void }) => (
  <button
    type="button"
    aria-expanded={!folded}
    onClick={toggle}
    className={cn(
      "mx-2 flex min-h-hit w-[calc(100%-16px)] items-center gap-1.5 rounded-control px-2 pt-1 text-start text-meta font-semibold text-muted",
      pressRow,
      ringInside,
    )}
  >
    <Icon name="chevronDown" size={16} className={folded ? "-rotate-90 rtl:rotate-90" : ""} />
    <span dir="auto" className="min-w-0 truncate">
      {name}
    </span>
  </button>
)

/** A Section's name: it folds its Rooms; its menu is for those who may change it. */
const SectionHead = ({
  view,
  s,
  collapsed,
  toggle,
}: {
  view: GroupView
  s: GroupView["sections"][number]
  collapsed: boolean
  toggle: () => void
}) => {
  const session = useSession()
  const toast = useToast()
  const [deleting, setDeleting] = useState(false)
  const admin = can(view.myPermissions, "ManageRooms")
  const settings = { _tag: "SectionSettings", groupId: view.group.id, sectionId: s.id, fromGroup: false } as const
  const remove = () =>
    void session
      .call("groups.deleteSection", { sectionId: s.id as never })
      .then(() => session.call("groups.get", { groupId: view.group.id }))
      .then((g) => session.update((st) => applyGroupGet(st, g)))
      .catch((e: Error) => toast(e.message))
  return (
    <>
      <WithMenu
        label={t("ctx.section")}
        of={s.name}
        all={items([
          admin ? { value: "edit", label: t("ctx.editSection"), icon: "edit" } : null,
          can(view.myPermissions, "ManageRoles")
            ? { value: "permissions", label: t("perm.tab.permissions"), icon: "shield" }
            : null,
          admin ? { value: "delete", label: t("deleteSection"), icon: "trash", danger: true, separated: true } : null,
        ])}
        onPick={(v) => {
          if (v === "edit") openSheet(settings)
          else if (v === "permissions") openSheet({ ...settings, tab: "permissions" })
          else if (v === "delete") setDeleting(true)
        }}
      >
        <FoldHead name={s.name} folded={collapsed} toggle={toggle} />
      </WithMenu>
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t("list.deleteSection", { name: s.name })}
        text={t("list.deleteSectionText")}
        action={t("deleteSection")}
        onConfirm={remove}
      />
    </>
  )
}

const memberCount = (people: number, bots: number) =>
  bots > 0
    ? `${t("group.members", { count: people })} · ${t("group.bots", { count: bots })}`
    : t("group.members", { count: people })

/** The top of the Rooms: Back with one pane, the Group's name (its settings), search, and what else can be done. */
const GroupHead = ({ view }: { view: GroupView }) => {
  const people = view.members.filter((m) => !isBotMember(m.memberId)).length
  const { store } = useSessionState()
  const act = useRowActions()
  const id = view.group.id
  const row = store.home.find((r) => r.type === "group" && r.group.id === id)
  const settings = () => openSheet({ _tag: "GroupSettings", groupId: id })
  const { panes, listWidth } = useLayout()
  /** Too narrow for the name and two buttons: Search is in the menu. */
  const slim = panes > 1 && listWidth < 340
  return (
    <header className="flex shrink-0 items-center gap-1 px-2 pt-3 pb-2 short:pt-1.5 short:pb-0.5">
      {/* Beside a conversation the way back is the strip's, or the list is there too. */}
      {useMobile() ? <IconButton label={t("common.backToChats")} icon="back" onClick={back} /> : null}
      <button
        type="button"
        className={cn(
          "flex min-h-hit min-w-0 flex-1 items-center gap-2 rounded-control px-1 text-start",
          pressRow,
          ringInside,
        )}
        onClick={settings}
      >
        <GroupAvatar group={view.group} size={36} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1 text-name leading-tight font-bold">
            <span dir="auto" className="truncate">
              {view.group.name}
            </span>
            <Icon name="chevronRight" size={16} className="shrink-0 rtl:-scale-x-100" />
          </span>
          <span className="truncate text-meta text-muted">{memberCount(people, view.members.length - people)}</span>
          <Said words={[t("settings.title")]} />
        </span>
      </button>
      {slim ? null : <SearchButton />}
      <Menu
        label={t("list.menuOf", { name: view.group.name })}
        items={items([
          slim ? { value: "search", label: t("list.search"), icon: "search" } : null,
          { value: "settings", label: t("settings.title"), icon: "gear", separated: slim },
          can(view.myPermissions, "CreateInvites")
            ? { value: "invite", label: t("group.invite"), icon: "userPlus" }
            : null,
          store.summaries.mine[id] ? { value: "summaries", label: t("sum.title"), icon: "bot" } : null,
          row?.type === "group" && row.unreadRooms > 0
            ? { value: "read", label: t("folders.markAllRead"), icon: "checkCheck", separated: true }
            : null,
        ])}
        onPick={(v) => {
          if (v === "search") openFind()
          else if (v === "settings") settings()
          else if (v === "invite") openSheet({ _tag: "AddMembers", groupId: id })
          else if (v === "summaries") openSheet({ _tag: "MySummaries", groupId: id })
          else if (v === "read" && row) act.markRead([row])
        }}
        trigger={<IconButton label={t("list.menuOf", { name: view.group.name })} icon="more" />}
      />
    </header>
  )
}

/** A Group's Sections and their Rooms, Threads and Channels. `find` keeps the Rooms and Channels whose name has it. */
export const GroupRooms = ({ view, find = "" }: { view: GroupView; find?: string }) => {
  const { store } = useSessionState()
  const session = useSession()
  const route = useAppRoute()
  const single = useMobile()
  const [collapsed, setCollapsed] = useState<ReadonlyArray<string>>([])
  const groupId = view.group.id
  const roomIds = view.rooms.map((r) => r.room.id).join(",")
  useEffect(() => {
    const v = session.getState().store.groups[groupId]
    if (v) void loadThreads(session, v)
  }, [session, groupId, roomIds])
  const open = openConversationId(route, store, single)
  const rooms = orderedRooms(view).filter((r) => r.room.name.toLowerCase().includes(find))
  const links = store.server.rules.channels
    ? view.channelLinks.filter((l) => l.channel.name.toLowerCase().includes(find))
    : []
  const inSection = (sectionId: string | null) => [
    ...rooms
      .filter((r) => r.room.sectionId === sectionId)
      .map((r) => <RoomRow key={r.room.id} view={view} r={r} active={open === r.room.conversationId} />),
    ...links
      .filter((l) => l.sectionId === sectionId)
      .map((l) => (
        <ChannelLinkRow
          key={`ch-${l.channelId}`}
          view={view}
          link={l}
          active={route._tag === "GroupChannel" && route.channelId === l.channelId}
        />
      )),
  ]
  const list = "m-0 flex list-none flex-col p-0"
  const loose = inSection(null)
  return (
    <>
      {loose.length ? <ul className={list}>{loose}</ul> : null}
      {view.sections.map((s) => {
        // A search opens every Section and leaves out the ones without a match.
        const folded = find === "" && collapsed.includes(s.id)
        const rows = inSection(s.id)
        return find !== "" && rows.length === 0 ? null : (
          <section key={s.id} aria-label={s.name} className="pt-1">
            <SectionHead
              view={view}
              s={s}
              collapsed={folded}
              toggle={() => setCollapsed((c) => (folded ? c.filter((x) => x !== s.id) : [...c, s.id]))}
            />
            {folded ? null : <ul className={list}>{rows}</ul>}
          </section>
        )
      })}
      {find === "" && can(view.myPermissions, "ManageRooms") ? (
        <button
          type="button"
          className={cn(line(false), "mt-1 text-accent-text")}
          onClick={() => openSheet({ _tag: "AddRoom", groupId })}
        >
          <span className="flex w-6 shrink-0 justify-center">
            <Icon name="plus" size={20} />
          </span>
          {t("list.addRoom")}
        </button>
      ) : null}
    </>
  )
}

export const RoomsSidebar = ({ groupId }: { groupId: string }) => {
  const view = useSessionState().store.groups[groupId]
  if (!view) return null
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <GroupHead view={view} />
      <nav
        aria-label={t("group.roomsIn", { name: view.group.name })}
        className="min-h-0 flex-1 overflow-y-auto pb-6 max-md:pb-[max(24px,env(safe-area-inset-bottom))]"
      >
        <KeepLive />
        <GroupRooms view={view} />
      </nav>
    </div>
  )
}
