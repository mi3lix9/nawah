// An open Group's Rooms: its name on top, then its Sections with their Rooms, the Channels linked into it, and under
// each Room the Threads I follow there. Every row has its menu on a right click, a long press and a button.
import { can, type GroupView, isCapped, loadThreadList, myRoomPermissions, sameId, threadIsUnread } from "@nawah/client"
import {
  type ChannelLink,
  countsUnread,
  isMuted,
  isBotMember,
  type Message as ChatMessage,
  type RoomWithUnread,
} from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { Link, One } from "one"
import { memo, type ReactNode, useEffect, useMemo, useState } from "react"
import { useLayout, useMobile } from "../../app/layout.ts"
import { useGroupFailed } from "../../app/loads.ts"
import {
  back,
  groupChannelHref,
  groupSettingsHref,
  navigate,
  openConversationId,
  openGroupSettings,
  openThread,
  replace,
  roomHref,
  useAppRoute,
  withSide,
} from "../../app/nav.ts"
import { groupHref } from "../../app/route.ts"
import { threadName } from "../../app/select.ts"
import { openSheet, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import type { Session } from "../../session/session.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Badge,
  cn,
  Confirm,
  ContextMenu,
  Empty,
  Failed,
  Icon,
  IconButton,
  KeepLive,
  Menu,
  type MenuItem,
  PageList,
  SearchPill,
  Skeleton,
  useToast,
} from "../../ui/index.ts"
import { reloadGroup } from "../group/data.ts"
import { appOrigin } from "../group/origin"
import { markRoomsRead, useRoomActions } from "../group/roomActions.ts"
import { RoomGlyph } from "../group/RoomIcon.tsx"
import { MuteSheet, useNotify } from "../group/MuteSheet.tsx"
import { useMemberTotal } from "../group/members.ts"
import { addWords, memberCount } from "../group/say.ts"
import { Offline } from "../group/settings/Page.tsx"
import { SectionSheet } from "../group/SectionSheet.tsx"
import { useThreadActions } from "../thread/actions.ts"
import { GroupAvatar } from "./avatars.tsx"
import { openFind } from "./findState.ts"
import { SearchButton } from "./SearchButton.tsx"
import { foldedAtFirst, MANY_ROOMS, type RoomItem, roomItems, UNREAD } from "./roomItems.ts"

/** Threads shown under a Room; the rest are one press away, in the Room. */
const THREADS = 5
/** Enough to say "N more" exactly up to 20. */
const THREADS_LOAD = THREADS + 21

const loadThreads = (session: Session, conversationId: string) =>
  session
    .call("threads.inConversation", {
      conversationId: conversationId as never,
      closed: false,
      subscribed: true,
      before: null,
      limit: THREADS_LOAD,
    })
    .then((page) => session.update((s) => loadThreadList(s, conversationId, page)))
    .catch(() => {})

const keep = (items: ReadonlyArray<MenuItem | null | false>): ReadonlyArray<MenuItem> =>
  items.filter((x): x is MenuItem => x !== null && x !== false)

/** A row and its menu. The button shows on hover and focus, over the row's end; a finger holds the row. */
const WithMenu = ({
  name,
  items,
  onPick,
  children,
}: {
  name: string
  items: ReadonlyArray<MenuItem>
  onPick: (value: string) => void
  children: ReactNode
}) => {
  const [open, setOpen] = useState(false)
  if (items.length === 0) return <div className="px-2">{children}</div>
  const label = t("gs.optionsFor", { name })
  return (
    <div className="group/row relative px-2">
      <ContextMenu label={label} items={items} onPick={onPick}>
        {children}
      </ContextMenu>
      <div
        className={cn(
          "absolute inset-y-0 end-2 hidden items-center rounded-control bg-bg md:group-focus-within/row:flex md:group-hover/row:flex",
          open && "md:flex",
        )}
      >
        <Menu
          label={label}
          items={items}
          onPick={onPick}
          open={open}
          onOpenChange={setOpen}
          trigger={<IconButton label={label} icon="more" size={20} />}
        />
      </div>
    </div>
  )
}

const ROW =
  "flex min-h-hit w-full items-center gap-3 rounded-control px-3 text-start text-name transition-colors duration-snappy max-md:min-h-13"
const look = (active: boolean, unread: boolean) =>
  cn(
    ROW,
    active ? "bg-selected" : "hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]",
    unread ? "font-semibold text-ink" : "text-ink-2",
  )

/** What is new: "@" when someone means me, else a dot. Said in words too. */
const News = ({
  unread,
  mentioned = false,
  quiet = false,
}: {
  unread: boolean
  mentioned?: boolean
  /** Muted, or below its level: grey. */
  quiet?: boolean
}) =>
  mentioned ? (
    <Badge mention label={t("common.mentionsYou")} />
  ) : unread ? (
    <>
      <span
        aria-hidden="true"
        className={cn("h-2.5 w-2.5 shrink-0 rounded-pill", quiet ? "bg-control" : "bg-accent")}
      />
      <span className="sr-only">{t("common.unread")}</span>
    </>
  ) : null

const RoomRow = memo(({ view, r, active }: { view: GroupView; r: RoomWithUnread; active: boolean }) => {
  const session = useSession()
  const toast = useToast()
  const act = useRoomActions(view.group.id)
  const [deleting, setDeleting] = useState(false)
  /** null: not opened yet, so a long list holds no sheet per Room. */
  const [muting, setMuting] = useState<boolean | null>(null)
  const { room } = r
  const notify = useNotify(view.group.id, r)
  const muted = notify?.muted === true
  /** New, but at this level, or while it is muted, it doesn't call for me. */
  const calls = countsUnread(r, notify?.level ?? notify?.groupLevel ?? "all", r.mutedUntil, Date.now())
  const href = roomHref(view.group.id, room.id)
  const manage = can(view.myPermissions, "ManageRooms")
  const roles = can(view.myPermissions, "ManageRoles")
  const items = keep([
    r.unread && { value: "read", label: t("gs.markRead"), icon: "check" },
    { value: "copy", label: t("gs.copyLink"), icon: "link" },
    notify && { value: "mute", label: t(muted ? "gs.unmute" : "gs.mute"), icon: muted ? "bell" : "bellOff" },
    (manage || roles) && { value: "settings", label: t("gs.roomSettings"), icon: "gear", separated: true },
    roles && { value: "can", label: t("gs.roomCan"), icon: "shield" },
    manage && view.rooms.length > 1 && { value: "order", label: t("gs.orderRooms"), icon: "bullets" },
    manage &&
      view.rooms.length > 1 && {
        value: "delete",
        label: t("gs.deleteRoom"),
        icon: "trash",
        danger: true,
        separated: true,
      },
  ])
  const pick = (v: string) => {
    if (v === "read") markRoomsRead(session, [r])
    else if (v === "mute") {
      if (muted) notify?.mute(null)
      else setMuting(true)
    } else if (v === "copy")
      void One.Clipboard.setString(`${appOrigin()}${href}`).then(
        () => toast(t("gs.linkCopied")),
        () => toast(t("copyFailed")),
      )
    else if (v === "settings") openGroupSettings(view.group.id, "rooms", room.id)
    else if (v === "can") openGroupSettings(view.group.id, "rooms", room.id, "can")
    else if (v === "order") openGroupSettings(view.group.id, "rooms")
    else if (v === "delete") setDeleting(true)
  }
  return (
    <>
      <WithMenu name={room.name} items={items} onPick={pick}>
        <Link href={href as never} asChild>
          <a
            href={href}
            aria-current={active ? "page" : undefined}
            className={look(active, calls)}
            // Open already: it stays where it is.
            onClick={active ? (e: { preventDefault?: () => void }) => e.preventDefault?.() : undefined}
          >
            <span className="flex w-6 shrink-0 justify-center">
              <RoomGlyph icon={room.icon} kind={room.kind} size={19} />
            </span>
            <span dir="auto" className="min-w-0 flex-1 truncate">
              {room.name}
            </span>
            {muted ? (
              <>
                <Icon name="bellOff" size={16} className="text-muted" />
                <span className="sr-only">{t("gs.muted")}</span>
              </>
            ) : null}
            <News unread={r.unread} mentioned={r.mentioned} quiet={!calls} />
          </a>
        </Link>
      </WithMenu>
      {muting === null ? null : (
        <MuteSheet groupId={view.group.id} room={r} open={muting} onClose={() => setMuting(false)} />
      )}
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t("gs.deleteRoomTitle", { name: room.name })}
        text={t("gs.deleteRoomText")}
        action={t("gs.deleteRoom")}
        onConfirm={() => {
          if (active) void replace(groupHref(view.group.id))
          void act.deleteRoom(room.id)
        }}
      />
    </>
  )
})

/** The open Threads I follow in a Room, under it. They load as the Room comes near the screen. */
const RoomThreads = memo(({ view, r, active }: { view: GroupView; r: RoomWithUnread; active: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const act = useThreadActions()
  const current = useUi((u) => u.threadRootId)
  const conversationId = r.room.conversationId as string
  useEffect(() => void loadThreads(session, conversationId), [session, conversationId])
  const all = (store.threadLists[conversationId] ?? []).filter(
    (m) => m.threadClosedAt === null && store.threadSubscribed[m.id] === true,
  )
  if (all.length === 0) return null
  const rest = all.length - Math.min(all.length, THREADS)
  const moderates = can(myRoomPermissions(store, r.room.id), "ManageThreads")
  const open = (m: ChatMessage) => {
    act.markRead(m.id)
    if (active) openThread(m.id)
    // In another Room: that Room, with the Thread beside or over it.
    else void navigate(withSide(roomHref(view.group.id, r.room.id), { _tag: "thread", rootId: m.id, pins: false }))
  }
  return (
    <ul aria-label={t("threads.of", { room: r.room.name })} className="m-0 list-none p-0">
      {all.slice(0, THREADS).map((m) => {
        const fresh = threadIsUnread(store, m.id)
        const mine = moderates || sameId(m.authorId, store.me?.person.id)
        const items = keep([
          fresh && { value: "read", label: t("gs.markRead"), icon: "check" },
          { value: "leave", label: t("gs.unfollow"), icon: "bellOff" },
          mine && { value: "close", label: t("gs.closeThread"), icon: "lock", separated: true },
          mine && { value: "delete", label: t("gs.deleteThread"), icon: "trash", danger: true },
        ])
        return (
          <li key={m.id}>
            <WithMenu
              name={act.name(m)}
              items={items}
              onPick={(v) => {
                if (v === "read") act.markRead(m.id)
                else if (v === "leave") void act.follow(m.id, false)
                else if (v === "close") void act.setClosed(m.id, true)
                else if (v === "delete") act.askDelete(m.id)
              }}
            >
              <button
                type="button"
                aria-current={current === m.id ? "true" : undefined}
                className={cn(look(current === m.id, fresh), "ps-12 text-sub")}
                onClick={() => open(m)}
              >
                <Icon name="thread" size={16} />
                <span dir="auto" className="min-w-0 flex-1 truncate">
                  {threadName(m) || t("title.thread")}
                </span>
                <News unread={fresh} quiet={isMuted(r.mutedUntil, Date.now())} />
              </button>
            </WithMenu>
          </li>
        )
      })}
      {rest > 0 ? (
        <li className="px-2">
          <button
            type="button"
            className={cn(look(false, false), "ps-12 text-sub")}
            onClick={() => void navigate(withSide(roomHref(view.group.id, r.room.id), { _tag: "threads" }))}
          >
            {t("threads.more", { count: all.length >= THREADS_LOAD ? `${rest}+` : rest })}
          </button>
        </li>
      ) : null}
    </ul>
  )
})

/** A Channel linked into the Group: it opens inside it. */
const ChannelRow = ({ view, link, active }: { view: GroupView; link: ChannelLink; active: boolean }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const href = groupChannelHref(view.group.id, link.channelId)
  const unread = (store.channels[link.channelId]?.unreadPosts ?? 0) > 0
  const items = keep([
    can(view.myPermissions, "ManageRooms") && {
      value: "unlink",
      label: t("gs.removeChannel"),
      icon: "minus",
      danger: true,
    },
  ])
  return (
    <div data-channel-link={link.channelId}>
      <WithMenu
        name={link.channel.name}
        items={items}
        onPick={() =>
          void session.call("channels.unlink", { channelId: link.channelId, groupId: view.group.id }).then(
            () => reloadGroup(session, view.group.id),
            (e: Error) => toast(e.message),
          )
        }
      >
        <Link href={href as never} asChild>
          <a href={href} aria-current={active ? "page" : undefined} className={look(active, unread)}>
            <span className="flex w-6 shrink-0 justify-center">
              <Icon name="megaphone" size={19} />
            </span>
            <span dir="auto" className="min-w-0 truncate">
              {link.channel.name}
            </span>
            <span className="min-w-0 flex-1 truncate text-meta font-normal text-muted">{t("gs.channel")}</span>
            <News unread={unread} />
          </a>
        </Link>
      </WithMenu>
    </div>
  )
}

/** A heading that folds what is under it. */
export const FoldHead = ({
  name,
  folded,
  toggle,
  unread = false,
}: {
  name: string
  folded: boolean
  toggle: () => void
  /** Something under it is new while it is folded. */
  unread?: boolean
}) => (
  <button
    type="button"
    aria-expanded={!folded}
    onClick={toggle}
    className="flex min-h-hit w-full items-center gap-1 rounded-control px-2 text-start text-meta font-semibold text-muted hover:text-ink"
  >
    <Icon
      name="chevronDown"
      size={16}
      className={cn("transition-transform duration-snappy ease-snappy", folded && "-rotate-90 rtl:rotate-90")}
    />
    <span dir="auto" className="min-w-0 flex-1 truncate">
      {name}
    </span>
    <News unread={unread} />
  </button>
)

const SectionHead = ({
  view,
  item,
  toggle,
  change,
}: {
  view: GroupView
  item: Extract<RoomItem, { kind: "head" }>
  toggle: () => void
  change: (sectionId: string) => void
}) => {
  const { section } = item
  const head = (
    <FoldHead name={section?.name ?? t("gs.unreadRooms")} folded={item.folded} toggle={toggle} unread={item.unread} />
  )
  if (section === null) return <div className="px-2 pt-2">{head}</div>
  const roles = can(view.myPermissions, "ManageRoles")
  const manage = can(view.myPermissions, "ManageRooms")
  const items = keep([
    manage && { value: "change", label: t("gs.sectionOptions", { name: section.name }), icon: "edit" },
    roles && { value: "can", label: t("gs.roomCan"), icon: "shield" },
  ])
  return (
    <div className="pt-2">
      <WithMenu
        name={section.name}
        items={items}
        onPick={(v) => (v === "change" ? change(section.id) : openGroupSettings(view.group.id, "sections", section.id))}
      >
        {head}
      </WithMenu>
    </div>
  )
}

/** One item of the list, whichever list it is in. */
const useRoomItem = (view: GroupView, toggle: (key: string) => void) => {
  const { store } = useSessionState()
  const route = useAppRoute()
  const open = openConversationId(route, store, useMobile())
  const [changing, setChanging] = useState<string | null>(null)
  const draw = (x: RoomItem) =>
    x.kind === "head" ? (
      <SectionHead view={view} item={x} toggle={() => toggle(x.section?.id ?? UNREAD)} change={setChanging} />
    ) : x.kind === "channel" ? (
      <ChannelRow
        view={view}
        link={x.link}
        active={route._tag === "GroupChannel" && route.channelId === x.link.channelId}
      />
    ) : (
      <>
        <RoomRow view={view} r={x.r} active={open === x.r.room.conversationId} />
        {x.key.startsWith(`${UNREAD}:`) ? null : (
          <RoomThreads view={view} r={x.r} active={open === x.r.room.conversationId} />
        )}
      </>
    )
  return { draw, sheet: <SectionSheet view={view} asked={changing} onClose={() => setChanging(null)} /> }
}

const useFolds = (view: GroupView) => {
  const [folded, setFolded] = useState(() => foldedAtFirst(view))
  const toggle = (key: string) => setFolded((f) => new Set(f.has(key) ? [...f].filter((x) => x !== key) : [...f, key]))
  return { folded, toggle }
}

/** A Group's Rooms inside a longer list: a company server's Home. `find` keeps those whose name has it. */
export const GroupRooms = ({ view, find = "" }: { view: GroupView; find?: string }) => {
  const { store } = useSessionState()
  const { folded, toggle } = useFolds(view)
  const { draw, sheet } = useRoomItem(view, toggle)
  return (
    <>
      {roomItems(view, { folded, find, channels: store.server.rules.channels }).map((x) => (
        <div key={x.key}>{draw(x)}</div>
      ))}
      {sheet}
    </>
  )
}

/** The top: Back with one pane, the Group's name (its settings), and what I can do here. */
const GroupHead = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const toast = useToast()
  const single = useMobile()
  const { store } = useSessionState()
  const [adding, setAdding] = useState(false)
  const [muting, setMuting] = useState(false)
  const notify = useNotify(view.group.id)
  const people = view.members.filter((m) => !isBotMember(m.memberId)).length
  const total = useMemberTotal(view)
  const manage = can(view.myPermissions, "ManageRooms")
  const invites = can(view.myPermissions, "CreateInvites") || can(view.myPermissions, "AddBots")
  const unread = view.rooms.filter((r) => r.unread)
  const groupId = view.group.id
  /** Too narrow for the name and two buttons: Search is in the menu. */
  const { listWidth, size } = useLayout()
  // A column of its own beside the list (xlarge) is narrow whatever the list is.
  const slim = !single && (size === "xlarge" || listWidth < 340)
  const items = keep([
    slim && { value: "search", label: t("list.search"), icon: "search" },
    invites && { value: "invite", label: addWords(store), icon: "userPlus" },
    unread.length > 0 && { value: "read", label: t("gs.markAllRead"), icon: "checkCheck" },
    notify && {
      value: "mute",
      label: t(notify.muted ? "gs.unmute" : "gs.muteTitle"),
      icon: notify.muted ? "bell" : "bellOff",
    },
    { value: "settings", label: t("gs.settings"), icon: "gear" },
    manage && { value: "room", label: t("gs.addRoom"), icon: "plus", separated: true },
    manage && { value: "section", label: t("gs.addSection"), icon: "bullets" },
    manage && view.rooms.length > 1 && { value: "order", label: t("gs.orderRooms"), icon: "arrowUpDown" },
  ])
  const pick = (v: string) => {
    if (v === "search") openFind()
    else if (v === "invite") openSheet({ _tag: "AddMembers", groupId })
    else if (v === "read") {
      markRoomsRead(session, unread)
      toast(t("gs.allRead"))
    } else if (v === "mute") {
      if (notify?.muted) notify.mute(null)
      else setMuting(true)
    } else if (v === "settings") openGroupSettings(groupId)
    else if (v === "room") openSheet({ _tag: "AddRoom", groupId })
    else if (v === "section") setAdding(true)
    else if (v === "order") openGroupSettings(groupId, "rooms")
  }
  const settings = groupSettingsHref(groupId)
  return (
    <header className="flex shrink-0 items-center gap-1 px-2 py-2">
      {/* Beside a conversation the way back is the strip's, or the list is there too. */}
      {single ? <IconButton label={t("common.backToChats")} icon="back" onClick={back} /> : null}
      <Link href={settings as never} asChild>
        <a
          href={settings}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-control px-1 text-ink hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]"
        >
          <GroupAvatar group={view.group} size={40} />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-0.5">
              <h1 dir="auto" className="m-0 min-w-0 truncate text-name leading-tight font-semibold">
                {view.group.name}
              </h1>
              <Icon name="chevronRight" size={16} className="text-muted rtl:-scale-x-100" />
            </span>
            <span className="block truncate text-meta text-muted">
              {total === null
                ? ""
                : isCapped(view)
                  ? memberCount(total, 0)
                  : memberCount(people, view.members.length - people)}
            </span>
          </span>
          <span className="sr-only">, {t("gs.settings")}</span>
        </a>
      </Link>
      {slim ? null : <SearchButton />}
      <Menu
        label={t("gs.more")}
        items={items}
        onPick={pick}
        trigger={<IconButton label={t("gs.more")} icon="more" />}
      />
      <SectionSheet view={view} asked={adding ? "new" : null} onClose={() => setAdding(false)} />
      <MuteSheet groupId={groupId} open={muting} onClose={() => setMuting(false)} />
    </header>
  )
}

const WIDTHS = ["w-1/2", "w-2/3", "w-2/5", "w-3/5"]

export const RoomsSidebar = ({ groupId }: { groupId: string }) => {
  const view = useSessionState().store.groups[groupId]
  if (view) return <Rooms key={groupId} view={view} />
  return <NoRoomsYet groupId={groupId} />
}

/** The Group isn't here: its Rooms are on their way, or they didn't load. Its name is known from the chat list. */
const NoRoomsYet = ({ groupId }: { groupId: string }) => {
  const single = useMobile()
  const { store } = useSessionState()
  const { failed, retry } = useGroupFailed(groupId)
  const group = store.home.flatMap((r) => (r.type === "group" && r.group.id === groupId ? [r.group] : []))[0]
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-1 px-2 py-2">
        {single ? <IconButton label={t("common.backToChats")} icon="back" onClick={back} /> : null}
        <div className="flex min-h-12 min-w-0 flex-1 items-center gap-3 px-1">
          {group ? (
            <>
              <GroupAvatar group={group} size={40} />
              <h1 dir="auto" className="m-0 min-w-0 truncate text-name leading-tight font-semibold">
                {group.name}
              </h1>
            </>
          ) : null}
        </div>
        <SearchButton />
      </header>
      <div className="px-3">
        <Offline />
      </div>
      {failed ? (
        <Failed title={t("gs.roomsFailed")} onRetry={retry} />
      ) : (
        <div role="status" aria-label={t("gs.roomsLoading")} className="flex flex-col gap-5 p-5">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className={cn("h-4", WIDTHS[i % WIDTHS.length])} />
          ))}
        </div>
      )}
    </div>
  )
}

const Rooms = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const [find, setFind] = useState("")
  const { folded, toggle } = useFolds(view)
  const { draw, sheet } = useRoomItem(view, toggle)
  const { channels } = store.server.rules
  const items = useMemo(() => roomItems(view, { folded, find, channels }), [view, folded, find, channels])
  const adds = can(view.myPermissions, "ManageRooms") && find === ""
  const single = useMobile()
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <GroupHead view={view} />
      {single ? (
        <div className="px-3 pb-1">
          <Offline />
        </div>
      ) : null}
      {view.rooms.length >= MANY_ROOMS ? (
        <div className="px-3 pb-2">
          <SearchPill
            label={t("gs.findRoom")}
            placeholder={`${t("gs.findRoom")} (${formatNumber(view.rooms.length)})`}
            value={find}
            onChange={setFind}
          />
        </div>
      ) : null}
      <nav
        aria-label={t("group.roomsIn", { name: view.group.name })}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {items.length === 0 ? (
          <Empty icon="search" title={t("gs.nothing")} text={t("gs.tryAnother")} />
        ) : (
          <PageList
            items={items}
            itemKey={(x) => x.key}
            estimatedRowHeight={48}
            overscan={4}
            initialRowCount={24}
            keyboardDismissMode="on-drag"
            style={{ scrollbarWidth: single ? "none" : "thin" }}
            renderItem={draw}
            header={<KeepLive />}
            end={
              <div className="px-2 pt-2 pb-6">
                {adds ? (
                  <button
                    type="button"
                    className={cn(ROW, "font-semibold text-accent-text")}
                    onClick={() => openSheet({ _tag: "AddRoom", groupId: view.group.id })}
                  >
                    <span className="flex w-6 shrink-0 justify-center">
                      <Icon name="plus" size={19} />
                    </span>
                    {t("gs.addRoom")}
                  </button>
                ) : null}
              </div>
            }
          />
        )}
      </nav>
      {sheet}
    </div>
  )
}
