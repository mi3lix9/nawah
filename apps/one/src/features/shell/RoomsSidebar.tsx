// Port of apps/web/src/shell/RoomsSidebar.ts (and the sidebar part of apps/web/src/features/thread/threads.ts): a
// multi-room Group's column. The Group header, its sections (folded by a click), rooms with icons and unread, and
// under each room the open threads I follow. Right click / long press: room, section and thread menus.
import {
  type GroupView,
  loadThreadList,
  markConversationRead,
  markThreadReadLocal,
  orderedRooms,
  sameId,
  setThreadSubscribed,
  threadIsUnread,
  can,
  myRoomPermissions,
} from "@nawah/client"
import { type ChannelLink, isBotMember, type Message as ChatMessage, type RoomWithUnread } from "@nawah/contracts"
import { Link, One } from "one"
import { useEffect, useState } from "react"
import { useMobile } from "../../app/mobile.ts"
import {
  back,
  groupChannelHref,
  homeHref,
  navigate,
  openConversationId,
  openThread,
  roomHref,
  useAppRoute,
} from "../../app/nav.ts"
import { threadName } from "../../app/select.ts"
import { openSheet, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import type { Session } from "../../session/session.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Badge, cn, ContextMenu, type ContextMenuItem, Icon, IconButton, useToast } from "../../ui/index.ts"
import { ChatTitle } from "../conversation/topbar.tsx"
import { RoomGlyph } from "../group/header.tsx"
import { GroupAvatar } from "./avatars.tsx"
import { absoluteHref } from "./platform.ts"

const SIDEBAR_THREADS = 5
/** The sidebar's page per Room: enough to say "N more" exactly up to 20. */
const SIDEBAR_LOAD = SIDEBAR_THREADS + 21

/** Loads the followed open threads of each room (web `LoadThreads` subscribed, on entering the Group). */
const loadSidebarThreads = (session: Session, view: GroupView) =>
  Promise.all(
    view.rooms.map((r) =>
      session
        .call("threads.inConversation", {
          conversationId: r.room.conversationId as never,
          closed: false,
          subscribed: true,
          before: null,
          limit: SIDEBAR_LOAD,
        })
        .then((page) => session.update((s) => loadThreadList(s, r.room.conversationId, page)))
        .catch(() => {}),
    ),
  )

/** One elbow of the tree: the line comes down from the Room's "#", then turns toward the thread. */
const Connector = ({ last, roomy }: { last: boolean; roomy: boolean }) => (
  <>
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute top-0 h-1/2 w-3 rounded-es-[7px] border-s border-b border-[var(--rule-strong)]",
        roomy ? "start-[32px] w-4" : "start-[27px]",
      )}
    />
    {last ? null : (
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-1/2 bottom-0 border-s border-[var(--rule-strong)]",
          roomy ? "start-[32px]" : "start-[27px]",
        )}
      />
    )}
  </>
)

/** The phone (touch) layout: taller rows and more air between rooms, sections and threads (Telegram/Discord mobile). */
const useRoomy = useMobile

const SidebarThreads = ({ view, r, here }: { view: GroupView; r: RoomWithUnread; here: boolean }) => {
  const { store } = useSessionState()
  const session = useSession()
  const toast = useToast()
  const current = useUi((u) => u.threadRootId)
  const roomy = useRoomy()
  const all = (store.threadLists[r.room.conversationId] ?? []).filter(
    (m) => m.threadClosedAt === null && store.threadSubscribed[m.id] === true,
  )
  if (all.length === 0) return null
  const shown = all.slice(0, SIDEBAR_THREADS)
  const rest = all.length - shown.length
  const capped = all.length >= SIDEBAR_LOAD
  const markRead = (rootId: string) => {
    session.update((s) => markThreadReadLocal(s, rootId))
    session.call("threads.markRead", { rootMessageId: rootId as never }).catch(() => {})
  }
  // Another room: go there first, then open the thread (on native once the room's push has landed, so the room
  // mounts and loads under it).
  const open = (m: ChatMessage) => {
    markRead(m.id)
    void (here ? Promise.resolve() : navigate(roomHref(view.group.id, r.room.id))).then(() => openThread(m.id))
  }
  const fail = (e: Error) => toast(e.message)
  return (
    // A small gap under the room, and between threads, so a highlighted one doesn't touch its neighbours.
    <ul aria-label={t("threads.of", { room: r.room.name })} className={roomy ? "mt-0.5 mb-2" : "mt-1 mb-0.5"}>
      {shown.map((m, i) => {
        const fresh = threadIsUnread(store, m.id)
        const mod = sameId(m.authorId, store.me?.person.id) || can(myRoomPermissions(store, r.room.id), "ManageThreads")
        const items = (
          [
            { value: "open", label: t("ctx.open"), icon: "thread" },
            fresh ? { value: "read", label: t("ctx.markRead"), icon: "check" } : null,
            { value: "leave", label: t("threads.unfollow"), icon: "bell" },
            mod ? { value: "close", label: t("threads.close"), icon: "lock", separated: true } : null,
            mod ? { value: "delete", label: t("threads.delete"), icon: "trash", danger: true } : null,
          ] satisfies ReadonlyArray<ContextMenuItem | null>
        ).filter((x) => x !== null)
        return (
          <li key={m.id} className={cn("relative", roomy ? "py-0.5" : "py-px")}>
            <Connector last={i === shown.length - 1 && rest === 0} roomy={roomy} />
            <ContextMenu
              label={t("threads.menu")}
              items={items}
              className="outline-none"
              onPick={(v) => {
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
              }}
            >
              <button
                type="button"
                aria-current={current === m.id ? "true" : undefined}
                aria-label={[threadName(m), fresh ? t("common.unread") : null].filter(Boolean).join(", ")}
                className={cn(
                  "me-2 flex items-center rounded-lg text-start transition hover:bg-[var(--hover)]",
                  roomy
                    ? "ms-[48px] min-h-10 w-[calc(100%-56px)] px-3 text-[15px]"
                    : "ms-[44px] w-[calc(100%-52px)] px-2 py-1 text-[14px]",
                  current === m.id && "bg-[var(--selected)] hover:bg-[var(--selected)]",
                  fresh && "font-semibold",
                  fresh || current === m.id ? "text-[var(--ink)]" : "text-[var(--muted)]",
                )}
                onClick={() => open(m)}
              >
                <span dir="auto" className="min-w-0 flex-1 truncate">
                  {threadName(m) || t("title.thread")}
                </span>
                {fresh ? (
                  <span aria-hidden="true" className="ms-2 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
                ) : null}
              </button>
            </ContextMenu>
          </li>
        )
      })}
      {rest > 0 ? (
        <li className={cn("relative", roomy ? "py-0.5" : "py-px")}>
          <Connector last roomy={roomy} />
          {/* The room's Threads list lives in its header (the thread slice); this opens the room. */}
          <button
            type="button"
            className={cn(
              "me-2 flex items-center rounded-lg text-start text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]",
              roomy
                ? "ms-[48px] min-h-10 w-[calc(100%-56px)] px-3 text-[13px]"
                : "ms-[44px] w-[calc(100%-52px)] px-2 py-1 text-xs",
            )}
            onClick={() => navigate(roomHref(view.group.id, r.room.id))}
          >
            {t("threads.more", { count: capped ? `${rest}+` : rest })}
          </button>
        </li>
      ) : null}
    </ul>
  )
}

const RoomRow = ({ view, r, active }: { view: GroupView; r: RoomWithUnread; active: boolean }) => {
  const session = useSession()
  const toast = useToast()
  const href = roomHref(view.group.id, r.room.id)
  const admin = can(view.myPermissions, "ManageRooms")
  const roomy = useRoomy()
  const items = (
    [
      { value: "open", label: t("ctx.open"), icon: "hash", href },
      r.unread ? { value: "read", label: t("ctx.markRead"), icon: "check" } : null,
      { value: "copy", label: t("ctx.copyLink"), icon: "link" },
      admin ? { value: "settings", label: t("roomSettings"), icon: "gear", separated: true } : null,
      can(view.myPermissions, "ManageRoles")
        ? { value: "permissions", label: t("perm.tab.permissions"), icon: "shield", separated: !admin }
        : null,
      admin && view.rooms.length > 1 ? { value: "delete", label: t("deleteRoom"), icon: "trash", danger: true } : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  const markRead = () => {
    const id = r.room.conversationId
    const s = session.getState().store
    const known = Math.max(s.conversations[id]?.lastReadSeq ?? 0, s.messages[id]?.at(-1)?.seq ?? 0)
    session.update((st) => markConversationRead(st, id, known))
    session.call("conversations.markRead", { conversationId: id as never, seq: 2_147_483_647 }).catch(() => {})
  }
  return (
    <li>
      <ContextMenu
        label={t("ctx.room")}
        items={items}
        className="outline-none"
        onPick={(v) =>
          v === "read"
            ? markRead()
            : v === "copy"
              ? void One.Clipboard.setString(absoluteHref(href)).then((ok) =>
                  toast(ok ? t("common.copied") : t("copyFailed")),
                )
              : v === "settings"
                ? openSheet({ _tag: "RoomSettings", groupId: view.group.id, roomId: r.room.id, fromGroup: false })
                : v === "permissions"
                  ? openSheet({
                      _tag: "RoomSettings",
                      groupId: view.group.id,
                      roomId: r.room.id,
                      fromGroup: false,
                      tab: "permissions",
                    })
                  : v === "delete"
                    ? openSheet({ _tag: "DeleteRoom", groupId: view.group.id, roomId: r.room.id, name: r.room.name })
                    : undefined
        }
      >
        <Link href={href as never} asChild>
          <a
            href={href}
            aria-current={active ? "page" : undefined}
            // Already open (e.g. /g/:id showing its first room): stay put, like the old web, so the pane keeps its
            // "new messages" divider instead of remounting under /g/:id/r/:room.
            onClick={active ? (e: { preventDefault?: () => void }) => e.preventDefault?.() : undefined}
            aria-label={[
              `#${r.room.name}`,
              r.mentioned ? t("common.mentionsYou") : null,
              r.unread ? t("common.unread") : null,
            ]
              .filter(Boolean)
              .join(", ")}
            // The open room is a filled accent pill (Telegram's selected topic).
            className={cn(
              "mx-2 flex items-center rounded-md px-3 transition",
              roomy ? "min-h-[52px] gap-3 rounded-xl ps-2 text-[16px]" : "gap-2 py-1.5 text-[15px]",
              active
                ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                : "hover:bg-[color-mix(in_srgb,var(--ink)_7%,transparent)]",
              !active && (r.unread ? "font-semibold text-[var(--ink)]" : "text-[var(--ink-2)]"),
            )}
          >
            {/* Phone: the glyph in a fixed tile, so emoji and drawn icons line up (Telegram's topic icons). */}
            <span
              className={cn(
                "flex shrink-0 items-center justify-center",
                roomy ? "h-8 w-8 rounded-[10px]" : "w-[18px]",
                active ? "opacity-90" : "text-[var(--muted)]",
                roomy && (active ? "bg-white/15" : "bg-[var(--surface-2)]"),
              )}
            >
              <RoomGlyph icon={r.room.icon} kind={r.room.kind} size={roomy ? 18 : 17} />
            </span>
            <span dir="auto" className="truncate">
              {r.room.name}
            </span>
            <span className="ms-auto flex items-center gap-1">
              {r.mentioned ? <Badge tone="mention" label={t("common.mentionsYou")} /> : null}
              {r.unread ? <Badge count={1} label={t("common.unread")} /> : null}
            </span>
          </a>
        </Link>
      </ContextMenu>
      <SidebarThreads view={view} r={r} here={active} />
    </li>
  )
}

/** A channel linked into the Group: a room with 📢 that opens the channel inside the Group. */
const ChannelLinkRow = ({ view, link, active }: { view: GroupView; link: ChannelLink; active: boolean }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const roomy = useRoomy()
  const href = groupChannelHref(view.group.id, link.channelId)
  const unread = (store.channels[link.channelId]?.unreadPosts ?? 0) > 0
  const items = (
    [
      { value: "open", label: t("ctx.open"), icon: "megaphone", href },
      can(view.myPermissions, "ManageRooms")
        ? { value: "unlink", label: t("channel.unlinkHere"), icon: "close", danger: true, separated: true }
        : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  return (
    <li data-channel-link={link.channelId}>
      <ContextMenu
        label={t("ctx.room")}
        items={items}
        className="outline-none"
        onPick={(v) =>
          v === "unlink"
            ? void session
                .call("channels.unlink", { channelId: link.channelId, groupId: view.group.id })
                .then(() => session.call("groups.get", { groupId: view.group.id as never }))
                .then((g) => session.update((st) => ({ ...st, groups: { ...st.groups, [g.group.id]: g } })))
                .catch((e: Error) => toast(e.message))
            : undefined
        }
      >
        <Link href={href as never} asChild>
          <a
            href={href}
            aria-current={active ? "page" : undefined}
            aria-label={[link.channel.name, t("channel.one"), unread ? t("common.unread") : null]
              .filter(Boolean)
              .join(", ")}
            className={cn(
              "mx-2 flex items-center rounded-md px-3 transition",
              roomy ? "min-h-[52px] gap-3 rounded-xl ps-2 text-[16px]" : "gap-2 py-1.5 text-[15px]",
              active
                ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                : "hover:bg-[color-mix(in_srgb,var(--ink)_7%,transparent)]",
              !active && (unread ? "font-semibold text-[var(--ink)]" : "text-[var(--ink-2)]"),
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "flex shrink-0 items-center justify-center text-[15px] leading-none",
                roomy ? "h-8 w-8 rounded-[10px] text-[17px]" : "w-[18px]",
                roomy && (active ? "bg-white/15" : "bg-[var(--surface-2)]"),
              )}
            >
              📢
            </span>
            <span dir="auto" className="truncate">
              {link.channel.name}
            </span>
            <span
              className={cn(
                "ms-auto rounded-full px-1.5 text-[10px] font-semibold tracking-wide uppercase",
                active ? "bg-white/20" : "bg-[var(--accent-soft)] text-[var(--accent)]",
              )}
            >
              {t("channel.badge")}
            </span>
          </a>
        </Link>
      </ContextMenu>
    </li>
  )
}

/** A heading that folds what is under it. */
export const FoldHead = ({ name, folded, toggle }: { name: string; folded: boolean; toggle: () => void }) => {
  const roomy = useRoomy()
  return (
    <button
      type="button"
      aria-expanded={!folded}
      onClick={toggle}
      className={cn(
        "flex w-full items-center gap-1 px-4 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase hover:text-[var(--ink)] rtl:normal-case rtl:tracking-normal",
        roomy ? "min-h-10 pt-3 pb-1 text-[13px]" : "py-1.5",
      )}
    >
      <span className={folded ? "-rotate-90 rtl:rotate-90" : ""}>
        <Icon name="chevronDown" size={14} />
      </span>
      <span dir="auto">{name}</span>
    </button>
  )
}

/** A Section's header: folds its rooms; for owner and admins, a right click edits or deletes it. */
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
  const head = <FoldHead name={s.name} folded={collapsed} toggle={toggle} />
  const admin = can(view.myPermissions, "ManageRooms")
  const manageRoles = can(view.myPermissions, "ManageRoles")
  if (!admin && !manageRoles) return head
  const items: ReadonlyArray<ContextMenuItem> = [
    ...(admin ? [{ value: "edit", label: t("ctx.editSection"), icon: "edit" as const }] : []),
    ...(manageRoles ? [{ value: "permissions", label: t("perm.tab.permissions"), icon: "shield" as const }] : []),
    ...(admin
      ? [{ value: "delete", label: t("deleteSection"), icon: "trash" as const, danger: true, separated: true }]
      : []),
  ]
  return (
    <ContextMenu
      label={t("ctx.section")}
      items={items}
      className="outline-none"
      onPick={(v) =>
        v === "edit"
          ? openSheet({ _tag: "SectionSettings", groupId: view.group.id, sectionId: s.id, fromGroup: false })
          : v === "permissions"
            ? openSheet({
                _tag: "SectionSettings",
                groupId: view.group.id,
                sectionId: s.id,
                fromGroup: false,
                tab: "permissions",
              })
            : v === "delete"
              ? void session
                  .call("groups.deleteSection", { sectionId: s.id as never })
                  .then(() => session.call("groups.get", { groupId: view.group.id as never }))
                  .then((g) => session.update((st) => ({ ...st, groups: { ...st.groups, [g.group.id]: g } })))
                  .catch((e: Error) => toast(e.message))
              : undefined
      }
    >
      {head}
    </ContextMenu>
  )
}

const memberCount = (people: number, bots: number) =>
  bots > 0
    ? `${t("group.members", { count: people })} · ${t("group.bots", { count: bots })}`
    : t("group.members", { count: people })

/** The top of the rooms column: Back (web), then the Group's name and member count, one button to Group settings. */
const GroupHead = ({ view }: { view: GroupView }) => {
  const people = view.members.filter((m) => !isBotMember(m.memberId)).length
  return (
    <header className="flex shrink-0 items-center gap-1 px-3 pt-3 pb-2 max-md:border-b max-md:border-[var(--rule)] max-md:pb-3">
      {/* iOS: the stack header has Back. */}
      {process.env.ONE_PLATFORM === "web" ? (
        <Link href={homeHref} asChild>
          <a
            href={homeHref}
            aria-label={t("common.backToChats")}
            className="-ms-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--ink)_7%,transparent)]"
          >
            {/* ‹ toward the chat list: the start side in either direction. */}
            <span className="-scale-x-100 rtl:scale-x-100">
              <Icon name="chevronRight" size={20} />
            </span>
          </a>
        </Link>
      ) : process.env.ONE_PLATFORM === "android" ? (
        <IconButton
          label={t("common.backToChats")}
          icon="back"
          className="-ms-1 h-9 w-9 shrink-0"
          onClick={() => void back()}
        />
      ) : null}
      {/* The whole title opens Group settings. */}
      <ChatTitle
        avatar={<GroupAvatar group={view.group} size={40} />}
        name={view.group.name}
        sub={memberCount(people, view.members.length - people)}
        label={t("settings.title")}
        className="-my-1 -ms-1"
        onClick={() => openSheet({ _tag: "GroupSettings", groupId: view.group.id })}
      />
    </header>
  )
}

/** A Group's Sections and their rooms, threads and channels. `find` keeps the rooms and channels whose name has it. */
export const GroupRooms = ({ view, find = "" }: { view: GroupView; find?: string }) => {
  const { store } = useSessionState()
  const session = useSession()
  const route = useAppRoute()
  const mobile = useMobile()
  const [collapsed, setCollapsed] = useState<ReadonlyArray<string>>([])
  const groupId = view.group.id
  const roomIds = view.rooms.map((r) => r.room.id).join(",")
  useEffect(() => {
    const v = session.getState().store.groups[groupId]
    if (v) void loadSidebarThreads(session, v)
  }, [session, groupId, roomIds])
  const open = openConversationId(route, store, mobile)
  const rooms = orderedRooms(view).filter((r) => r.room.name.toLowerCase().includes(find))
  const links = store.server.rules.channels
    ? view.channelLinks.filter((l) => l.channel.name.toLowerCase().includes(find))
    : []
  const bySection = (sectionId: string | null) => [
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
  return (
    <>
      {bySection(null).length ? (
        <ul className={cn("mb-2", mobile && "flex flex-col gap-1")}>{bySection(null)}</ul>
      ) : null}
      {view.sections.map((s) => {
        // A search opens every Section and leaves out the ones without a match.
        const folded = find === "" && collapsed.includes(s.id)
        const rows = bySection(s.id)
        return find !== "" && rows.length === 0 ? null : (
          <section key={s.id} className={mobile ? "mb-4" : "mb-2"}>
            <SectionHead
              view={view}
              s={s}
              collapsed={folded}
              toggle={() => setCollapsed((c) => (folded ? c.filter((x) => x !== s.id) : [...c, s.id]))}
            />
            {folded ? null : <ul className={cn(mobile && "flex flex-col gap-1")}>{rows}</ul>}
          </section>
        )
      })}
    </>
  )
}

export const RoomsSidebar = ({ groupId }: { groupId: string }) => {
  const view = useSessionState().store.groups[groupId]
  const mobile = useMobile()
  if (!view) return null
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <GroupHead view={view} />
      <nav
        aria-label={t("group.roomsIn", { name: view.group.name })}
        className={cn("min-h-0 flex-1 overflow-y-auto", mobile ? "px-1 pt-2 pb-6" : "py-2")}
      >
        <GroupRooms view={view} />
      </nav>
    </div>
  )
}
