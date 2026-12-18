// Port of apps/web/src/shell/HomeList.ts: the chat list (search, filter, rows, New, me) and the phone's bottom bar.
// One layout, pinned or not: the rail is this same list narrowed to its first column (toggle, New, avatars), and its
// peek widens it in place (styles in app.css: .side-row, .rail-pill, .rail-fade, .rail-only).
import {
  homeRowPreview,
  homeRowTitle,
  markConversationRead,
  presenceOf,
  botDot,
  rowTime,
  unreadConversations,
} from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { Link, One } from "one"
import { Menu as OneMenu } from "one/ui"
import { type ReactNode, useState } from "react"
import { useMobile } from "../../app/mobile.ts"
import {
  conversationHref,
  groupHref,
  homeHref,
  multiRoomGroup,
  navigate,
  openConversationId,
  settingsHref,
  settingsRoute,
  useAppRoute,
} from "../../app/nav.ts"
import { LIST_KINDS, type ListKind, ofKind } from "../../app/select.ts"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Avatar,
  Badge,
  BotBadge,
  cn,
  ContextMenu,
  type ContextMenuItem,
  Icon,
  IconButton,
  Menu,
  Tooltip,
  useToast,
} from "../../ui/index.ts"
import { menuPopupClass } from "../../ui/Menu.tsx"
import { SearchField } from "../../ui/SearchField.tsx"
import { AccountFooter } from "./AccountMenu.tsx"
import { BotAvatar, GroupAvatar, PersonAvatar } from "./avatars.tsx"
import { absoluteHref, useListShortcut, useSwipeToEnd } from "./platform.ts"

const AVATAR = 40

const RowAvatar = ({ row }: { row: HomeRow }) => {
  const { store } = useSessionState()
  if (row.type === "group") return <GroupAvatar group={row.group} size={AVATAR} />
  const c = row.conversation
  const bot = row.members.bots[0]
  if (c.kind === "bot-chat" && bot) return <BotAvatar bot={bot.bot} size={AVATAR} dot={botDot(store, bot)} />
  const person = row.members.people[0]
  if (c.kind === "chat" && person)
    return <PersonAvatar person={person.person} size={AVATAR} dot={presenceOf(store, person)} />
  const title = homeRowTitle(row)
  return <Avatar name={title} color={colorFor(title)} size={AVATAR} />
}

/** Row actions: mark read, copy link, Group settings, leave. */
const useRowActions = () => {
  const session = useSession()
  const toast = useToast()
  return {
    markRead: (conversationId: string) => {
      const s = session.getState().store
      const row = s.home.find((r) => r.type === "conversation" && r.conversation.id === conversationId)
      const known = Math.max(
        s.conversations[conversationId]?.lastReadSeq ?? 0,
        s.messages[conversationId]?.at(-1)?.seq ?? 0,
        row?.type === "conversation" ? (row.lastMessage?.seq ?? 0) : 0,
      )
      session.update((st) => markConversationRead(st, conversationId, known))
      // The server stops at the conversation's last message, so the largest seq reads them all.
      session
        .call("conversations.markRead", { conversationId: conversationId as never, seq: 2_147_483_647 })
        .catch(() => {})
    },
    copyLink: (href: string) =>
      void One.Clipboard.setString(absoluteHref(href)).then((ok) => toast(ok ? t("common.copied") : t("copyFailed"))),
    leave: (groupId: string) =>
      void session
        .call("groups.leave", { groupId: groupId as never })
        .then(() => navigate(homeHref))
        .catch((e: Error) => toast(e.message)),
  }
}

const Row = ({ row, active, mobile }: { row: HomeRow; active: boolean; mobile: boolean }) => {
  const { store } = useSessionState()
  const actions = useRowActions()
  const title = homeRowTitle(row)
  const id = row.type === "group" ? row.group.id : row.conversation.id
  const href = row.type === "group" ? groupHref(id) : conversationHref(id)
  const unread = row.type === "group" ? row.unreadRooms > 0 : row.unread
  const time = row.type === "group" ? row.lastActivityAt : (row.lastMessage?.createdAt ?? row.conversation.createdAt)
  const isBot = row.type === "conversation" && row.conversation.kind === "bot-chat"
  const p = homeRowPreview(store, row)
  // On the phone, swipe an unread chat toward the line's end to mark it read (iOS Mail, WhatsApp).
  const swipe = useSwipeToEnd(mobile && row.type === "conversation" && row.unread, () => actions.markRead(id))
  const label = [
    title,
    isBot ? t("who.bot") : row.type === "group" ? t("title.group") : null,
    row.mentioned ? t("common.mentionsYou") : null,
    row.type === "group" && row.unreadRooms > 0
      ? t("home.roomsUnread", { count: row.unreadRooms })
      : unread
        ? t("common.unread")
        : null,
  ]
    .filter(Boolean)
    .join(", ")
  const role = row.type === "group" ? store.groups[row.group.id]?.me.role : undefined
  const items = (
    [
      { value: "open", label: t("ctx.open"), icon: "chat", href },
      row.type === "conversation" && row.unread ? { value: "read", label: t("ctx.markRead"), icon: "check" } : null,
      { value: "copy", label: t("ctx.copyLink"), icon: "link" },
      row.type === "group" ? { value: "settings", label: t("settings.title"), icon: "gear", separated: true } : null,
      role !== undefined && role !== "owner"
        ? { value: "leave", label: t("group.leave"), icon: "logout", danger: true }
        : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  return (
    <li ref={swipe}>
      {/* Right click or a long press opens the row's menu. */}
      <ContextMenu
        label={t("ctx.chat")}
        items={items}
        className="ctx-target outline-none"
        onPick={(v) =>
          v === "read"
            ? actions.markRead(id)
            : v === "copy"
              ? actions.copyLink(href)
              : v === "settings"
                ? openSheet({ _tag: "GroupSettings", groupId: id })
                : v === "leave"
                  ? actions.leave(id)
                  : undefined
        }
      >
        <Link href={href as never} asChild>
          <a
            href={href}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            data-unread={unread ? "" : undefined}
            className="side-row relative mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5"
          >
            <span aria-hidden="true" className="rail-pill" />
            <span className="relative shrink-0">
              <RowAvatar row={row} />
              {/* On the rail the badges hide: unread shows as the edge pill, a mention as a dot on the avatar. */}
              {row.mentioned ? (
                <span
                  aria-hidden="true"
                  className="rail-only absolute -top-0.5 -inset-e-0.5 h-3 w-3 rounded-full bg-[var(--mention)] ring-2 ring-[var(--surface)]"
                />
              ) : null}
            </span>
            <div className="rail-fade min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span dir="auto" className={cn("truncate text-sm", unread ? "font-semibold" : "font-medium")}>
                  {title}
                </span>
                {isBot ? <BotBadge /> : null}
                <span className="ms-auto shrink-0 ps-2 text-xs text-[var(--muted)]">{rowTime(time, Date.now())}</span>
              </div>
              <div className="flex items-center gap-1.5 text-[13px] leading-5">
                <span
                  dir="auto"
                  className={cn(
                    "truncate",
                    p.tone === "warn"
                      ? "font-medium text-[var(--warn)]"
                      : p.tone === "accent"
                        ? "text-[var(--accent)]"
                        : "text-[var(--muted)]",
                  )}
                >
                  {p.text}
                </span>
                <span className="ms-auto flex shrink-0 items-center gap-1 ps-2">
                  {row.mentioned ? <Badge tone="mention" label={t("common.mentionsYou")} /> : null}
                  {row.type === "group" ? (
                    row.unreadRooms > 0 ? (
                      <Badge count={row.unreadRooms} label={t("home.roomsUnread", { count: row.unreadRooms })} />
                    ) : null
                  ) : row.unread ? (
                    <Badge count={1} label={t("common.unread")} />
                  ) : null}
                </span>
              </div>
            </div>
          </a>
        </Link>
      </ContextMenu>
    </li>
  )
}

/** Keeps the chat list open, or lets it shrink to its rail when a page opens (⌘B). A multi-room Group has its own. */
const PinToggle = ({ open, toggle }: { open: boolean; toggle: () => void }) => (
  <Tooltip label={open ? t("unpinList") : t("pinList")} side="bottom">
    <button
      type="button"
      aria-label={open ? t("unpinList") : t("pinList")}
      aria-pressed={open}
      onClick={toggle}
      className={cn(
        "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--hover)]",
        open ? "text-[var(--ink)]" : "text-[var(--muted)]",
      )}
    >
      <Icon name="sidebar" size={18} />
    </button>
  </Tooltip>
)

/** Inside the search pill, at its end: which chats to show (All, Unread, Mentions, People, Groups, Bots). Lit while
 *  one is picked. Android draws the kit's menu card. */
const FilterButton = ({ kind, pick }: { kind: ListKind; pick: (k: ListKind) => void }) => {
  const label = kind === "all" ? t("filterChats") : `${t("filterChats")}: ${t(`listKind.${kind}`)}`
  const trigger = (
    <button
      type="button"
      aria-label={label}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center transition-colors hover:bg-[var(--hover)]",
        process.env.ONE_PLATFORM === "web"
          ? cn(
              "h-9 w-9 rounded-md border shadow-xs",
              kind === "all"
                ? "border-[var(--rule)] bg-[var(--bg)] text-[var(--ink)]"
                : "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]",
            )
          : cn(
              "h-8 w-8 rounded-full",
              kind === "all" ? "text-[var(--ink-2)]" : "bg-[var(--accent-soft)] text-[var(--accent)]",
            ),
      )}
    >
      <Icon name="filter" size={17} />
    </button>
  )
  if (process.env.ONE_PLATFORM === "android")
    return (
      <Menu
        label={t("filterChats")}
        items={LIST_KINDS.map((k) => ({ value: k, label: t(`listKind.${k}`), checked: k === kind }))}
        onPick={(v) => pick(v as ListKind)}
        trigger={trigger}
      />
    )
  return (
    <OneMenu.Root>
      <OneMenu.Trigger render={trigger} />
      <OneMenu.Popup aria-label={t("filterChats")} side="bottom" align="end" sideOffset={6} className={menuPopupClass}>
        <OneMenu.RadioGroup value={kind} onValueChange={(v) => pick(v as ListKind)}>
          {LIST_KINDS.map((k) => (
            <OneMenu.RadioItem
              key={k}
              value={k}
              closeOnClick
              label={t(`listKind.${k}`)}
              className="flex w-full cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-start outline-none select-none data-[highlighted]:bg-[var(--hover)]"
            >
              {t(`listKind.${k}`)}
              <OneMenu.RadioItemIndicator className="ms-auto flex text-[var(--accent)]">
                <Icon name="check" size={15} />
              </OneMenu.RadioItemIndicator>
            </OneMenu.RadioItem>
          ))}
        </OneMenu.RadioGroup>
      </OneMenu.Popup>
    </OneMenu.Root>
  )
}

/** New, as a row shaped like a chat (ChatGPT's "New chat"): at the bottom, above me. */
const NewRow = () => (
  <button
    type="button"
    aria-label={t("newWhat")}
    onClick={() => setUi({ newOpen: true })}
    className="side-row mx-2 flex w-[calc(100%-1rem)] shrink-0 items-center gap-3 rounded-lg px-2 py-1.5 text-start"
  >
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--rule)] bg-[var(--surface-2)] text-[var(--ink)]">
      <Icon name="compose" size={18} />
    </span>
    <span className="rail-fade truncate text-sm font-semibold">{t("newChat")}</span>
  </button>
)

/** `rail`: the collapsed list (avatars only) on a wide screen. */
export const HomeList = ({ rail }: { rail: boolean }) => {
  const { store, connection } = useSessionState()
  const route = useAppRoute()
  const mobile = useMobile()
  const [query, setQuery] = useState("")
  const [kind, setKind] = useState<ListKind>("all")
  const group = multiRoomGroup(route, store)
  const keptOpen = useUi((u) => (group ? u.groupListOpen : u.listPinned))
  const toggle = () => setUi((u) => (group ? { groupListOpen: !u.groupListOpen } : { listPinned: !u.listPinned }))
  useListShortcut(toggle)
  const open = openConversationId(route, store, mobile)
  const q = query.trim().toLowerCase()
  // The rail has no filter control, so it shows every chat.
  const rows = store.home.filter(
    (r) => (rail || ofKind(r, kind)) && (q === "" || homeRowTitle(r).toLowerCase().includes(q)),
  )
  const isActive = (row: HomeRow) =>
    row.type === "group"
      ? (route._tag === "Group" || route._tag === "Room") && route.groupId === row.group.id
      : open === row.conversation.id
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Top: the toggle, then search and its filter (no title: the list names itself). On the rail only the toggle
          shows; the peek fades the search in beside it. */}
      {mobile && process.env.ONE_PLATFORM !== "web" ? (
        // Phone (native): Telegram's top bar. A big accent title with New at the end, then a pill search holding the filter.
        <header
          className="flex shrink-0 flex-col gap-3 px-4 pt-2 pb-3"
          style={
            process.env.ONE_PLATFORM === "android" ? { paddingTop: "calc(env(safe-area-inset-top) + 8px)" } : undefined
          }
        >
          <div className="flex h-11 items-center gap-2">
            <h1 className="m-0 min-w-0 flex-1 truncate text-[26px] font-bold text-[var(--accent)]">
              {t("tabs.chats")}
            </h1>
            <IconButton
              label={t("newWhat")}
              icon="compose"
              size={22}
              className="-me-2 h-11 w-11 rounded-full text-[var(--ink)]"
              onClick={() => setUi({ newOpen: true })}
            />
          </div>
          <SearchField
            label={t("home.find")}
            value={query}
            onChange={setQuery}
            className="h-12 gap-3 ps-4 pe-2"
            trailing={<FilterButton kind={kind} pick={setKind} />}
          />
        </header>
      ) : (
        <header className="list-head flex h-14 shrink-0 items-center gap-2 ps-[18px] pe-3 max-md:ps-3">
          {mobile ? null : <PinToggle open={keptOpen} toggle={toggle} />}
          <div className="rail-fade flex min-w-0 flex-1 items-center gap-2">
            <SearchField
              label={t("home.find")}
              value={query}
              onChange={setQuery}
              className="flex-1"
              trailing={process.env.ONE_PLATFORM === "web" ? undefined : <FilterButton kind={kind} pick={setKind} />}
            />
            {process.env.ONE_PLATFORM === "web" ? <FilterButton kind={kind} pick={setKind} /> : null}
          </div>
        </header>
      )}
      {connection === "offline" ? (
        <p
          role="status"
          className="rail-fade mx-3 mb-2 rounded-md bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]"
        >
          {t("home.reconnecting")}
        </p>
      ) : null}
      <nav aria-label={t("tabs.chats")} className="min-h-0 flex-1 overflow-y-auto pb-2">
        {rows.length === 0 ? (
          <p className="rail-fade px-6 py-10 text-center text-sm text-[var(--muted)]">
            {store.home.length === 0 ? t("home.empty") : t("home.noMatch")}
          </p>
        ) : (
          <ul className="flex flex-col gap-px">
            {rows.map((row) => (
              <Row
                key={row.type === "group" ? row.group.id : row.conversation.id}
                row={row}
                active={isActive(row)}
                mobile={mobile}
              />
            ))}
          </ul>
        )}
      </nav>
      {/* Bottom: New, above me. The phone has New in its top bar. */}
      {process.env.ONE_PLATFORM === "web" || !mobile ? (
        <div className="shrink-0 py-1">
          <NewRow />
        </div>
      ) : null}
      {/* Me, with the menu for status, Settings and the rest. The phone uses the bottom bar (native: the tabs). */}
      {mobile ? null : (
        <div className="shrink-0">
          <AccountFooter />
        </div>
      )}
    </div>
  )
}

const Tab = (o: { href: string; label: string; active: boolean; icon: ReactNode; badge: number }) => (
  <Link href={o.href as never} asChild>
    <a
      href={o.href}
      aria-current={o.active ? "page" : undefined}
      aria-label={o.badge > 0 ? t("withUnread", { label: o.label, count: o.badge }) : o.label}
      className={cn(
        "relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]",
        o.active ? "font-semibold text-[var(--accent)]" : "text-[var(--muted)]",
      )}
    >
      <span
        className={cn(
          "relative flex h-7 w-12 items-center justify-center rounded-lg",
          o.active && "bg-[var(--accent-soft)]",
        )}
      >
        {o.icon}
        {o.badge > 0 ? (
          <span className="absolute -top-1 inset-e-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--accent-ink)] ring-2 ring-[var(--bg)]">
            {String(o.badge)}
          </span>
        ) : null}
      </span>
      {o.label}
    </a>
  </Link>
)

/** The phone's bottom bar (Chats, Settings) under the list and the Settings list; web only (native has Tabs). */
export const BottomBar = () => {
  const { store } = useSessionState()
  const settings = settingsRoute(useAppRoute()) !== null
  const me = store.me
  return (
    <nav aria-label={t("main")} className="flex shrink-0 border-t border-[var(--rule)] bg-[var(--bg)]">
      <Tab
        href={homeHref}
        label={t("tabs.chats")}
        active={!settings}
        icon={<Icon name="chat" size={20} />}
        badge={unreadConversations(store)}
      />
      <Tab
        href={settingsHref()}
        label={t("tabs.settings")}
        active={settings}
        icon={me ? <PersonAvatar person={me.person} size={22} /> : <Icon name="user" size={20} />}
        badge={0}
      />
    </nav>
  )
}
