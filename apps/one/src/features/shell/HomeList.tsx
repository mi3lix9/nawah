// Port of apps/web/src/shell/HomeList.ts: the chat list (search, filter, rows, New, me) and the phone's bottom bar.
// Desktop: one layout, open or closed to its rail (the Shell narrows it; the words fade, the photos stay, styles in
// app.css: .rail-fade, .rail-pill, .rail-only); its button is ./SidebarToggle.tsx.
import {
  channelActivity,
  channelMuted,
  chatsChannelRows,
  feedTabShown,
  feedUnread,
  homeRowActivity,
  folderById,
  folderRows,
  homeRowPreview,
  homeRowTitle,
  markConversationRead,
  nowLineOf,
  presenceOf,
  botDot,
  rowMuted,
  rowTime,
  rowRing,
  type Store,
  homeUnread,
} from "@nawah/client"
import type { ChannelRow, HomeRow, PersonWithStatus } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { Link, One } from "one"
import { Menu as OneMenu } from "one/ui"
import { type ReactNode, useEffect, useState } from "react"
import { useMobile } from "../../app/mobile.ts"
import {
  type AppRoute,
  contactsHref,
  conversationHref,
  feedHref,
  goHome,
  groupHref,
  homeHref,
  openConversationId,
  settingsHref,
  settingsRoute,
  useAppRoute,
} from "../../app/nav.ts"
import { channelOfKind, LIST_KINDS, type ListKind, myStatus, ofKind } from "../../app/select.ts"
import { ChannelListRow } from "../channels/ChannelListRow.tsx"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { knownSeq, useFolderActions } from "../folders/actions.ts"
import { chatFolderItems, pickChatFolderItem } from "../folders/chatMenu.ts"
import { FolderTabs } from "../folders/FolderTabs.tsx"
import { iso, t } from "../../i18n.ts"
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
  useToast,
} from "../../ui/index.ts"
import { menuPopupClass } from "../../ui/Menu.tsx"
import { SearchField } from "../../ui/SearchField.tsx"
import { AccountMenu } from "./AccountMenu.tsx"
import { BotAvatar, GroupAvatar, PersonAvatar, useRowAvatar } from "./avatars.tsx"
import { absoluteHref, useSwipeSideways, useSwipeToEnd } from "./platform.ts"
import { SidebarToggle } from "./SidebarToggle.tsx"
import { homeTab, newWords, peopleTab } from "./tabs.ts"
import { useNow } from "../stories/data.ts"
import { Ringed } from "../stories/parts.tsx"
import { STORY_ROW_HEIGHT, StoryRow, StoryStack } from "../stories/StoryRow.tsx"
import { TabHeader } from "./TabHeader.tsx"
import { TAB_CLEARANCE } from "./FloatingTabs.tsx"

/** The closed list: photos only, centered (16 + 40 + 16), Discord's width. */
export const RAIL_WIDTH = 72

const myDot = (store: Store, me: PersonWithStatus) => {
  const st = myStatus(store, me)
  return st.dnd ? "dnd" : st.presence
}

/** The row's photo; a ring around it while that person or Group has stories (tapping the row still opens the chat). */
const RowAvatar = ({ row, now }: { row: HomeRow; now: number }) => {
  const { store } = useSessionState()
  const AVATAR = useRowAvatar()
  const ring = rowRing(store, row, now)
  if (row.type === "group")
    return <Ringed tone={ring} size={AVATAR} square render={(s) => <GroupAvatar group={row.group} size={s} />} />
  const c = row.conversation
  const bot = row.members.bots[0]
  if (c.kind === "bot-chat" && bot) return <BotAvatar bot={bot.bot} size={AVATAR} dot={botDot(store, bot)} />
  const person = row.members.people[0]
  if (c.kind === "chat" && person)
    return (
      <Ringed
        tone={ring}
        size={AVATAR}
        render={(s) => <PersonAvatar person={person.person} size={s} dot={presenceOf(store, person)} />}
      />
    )
  const title = homeRowTitle(row)
  return <Avatar name={title} color={colorFor(title)} size={AVATAR} />
}

/** Row actions: mark read, copy link, Group settings, leave. */
const useRowActions = () => {
  const session = useSession()
  const toast = useToast()
  return {
    markRead: (conversationId: string) => {
      const known = knownSeq(session.getState().store, conversationId)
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
        .then(goHome)
        .catch((e: Error) => toast(e.message)),
  }
}

export const Row = ({
  row,
  active,
  mobile,
  pinned,
  folderId,
  now,
}: {
  row: HomeRow
  active: boolean
  mobile: boolean
  pinned: boolean
  /** The open folder (null: All chats): where Pin acts, and what "Remove from" names. */
  folderId: string | null
  now: number
}) => {
  const { store } = useSessionState()
  const actions = useRowActions()
  const folderAct = useFolderActions()
  const muted = rowMuted(row, now)
  const title = homeRowTitle(row)
  const id = row.type === "group" ? row.group.id : row.conversation.id
  const href = row.type === "group" ? groupHref(id) : conversationHref(id)
  const unread = row.type === "group" ? row.unreadRooms > 0 : row.unread
  const time = row.type === "group" ? row.lastActivityAt : (row.lastMessage?.createdAt ?? row.conversation.createdAt)
  const isBot = row.type === "conversation" && row.conversation.kind === "bot-chat"
  const p = homeRowPreview(store, row)
  const line = nowLineOf(store, row)
  // On the phone, swipe an unread chat toward the line's end to mark it read (iOS Mail, WhatsApp).
  const swipe = useSwipeToEnd(mobile && row.type === "conversation" && row.unread, () => actions.markRead(id))
  const label = [
    title,
    isBot ? t("who.bot") : row.type === "group" ? t("title.group") : null,
    pinned ? t("folders.pinned") : null,
    muted ? t("mute.muted") : null,
    row.mentioned ? t("common.mentionsYou") : null,
    row.type === "group" && row.unreadRooms > 0
      ? t("home.roomsUnread", { count: row.unreadRooms })
      : unread
        ? t("common.unread")
        : null,
    line ? iso(line.text) : null,
    line?.needsMe ? t("sum.waitsOnYou") : null,
  ]
    .filter(Boolean)
    .join(", ")
  const role = row.type === "group" ? store.groups[row.group.id]?.me.role : undefined
  const items = (
    [
      { value: "open", label: t("ctx.open"), icon: "chat", href },
      row.type === "conversation" && row.unread ? { value: "read", label: t("ctx.markRead"), icon: "check" } : null,
      ...chatFolderItems(store, row, folderId, now),
      { value: "copy", label: t("ctx.copyLink"), icon: "link" },
      row.type === "group" ? { value: "settings", label: t("settings.title"), icon: "gear", separated: true } : null,
      // Only where a Bot reads the Group.
      row.type === "group" && store.summaries.mine[row.group.id]
        ? { value: "summaries", label: t("sum.title"), icon: "bot" }
        : null,
      role !== undefined && role !== "owner"
        ? { value: "leave", label: t("group.leave"), icon: "logout", danger: true }
        : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  return (
    <li ref={swipe} data-swipe-read={mobile && row.type === "conversation" && row.unread ? "" : undefined}>
      {/* Right click or a long press opens the row's menu. */}
      <ContextMenu
        label={t("ctx.chat")}
        items={items}
        className="ctx-target outline-none"
        onPick={(v) =>
          pickChatFolderItem(v, { store, row, folderId, now, act: folderAct })
            ? undefined
            : v === "read"
              ? actions.markRead(id)
              : v === "copy"
                ? actions.copyLink(href)
                : v === "settings"
                  ? openSheet({ _tag: "GroupSettings", groupId: id })
                  : v === "summaries"
                    ? openSheet({ _tag: "MySummaries", groupId: id })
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
              <RowAvatar row={row} now={now} />
              {/* On the rail the badges fade: unread shows as the edge pill, a mention as a dot on the photo. */}
              {row.mentioned ? (
                <span
                  aria-hidden="true"
                  className="rail-only absolute -top-0.5 -inset-e-0.5 h-3 w-3 rounded-full bg-[var(--mention)] ring-2 ring-[var(--surface)]"
                />
              ) : null}
            </span>
            <div className="rail-fade min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span dir="auto" className={cn("row-title truncate text-sm", unread ? "font-semibold" : "font-medium")}>
                  {title}
                </span>
                {isBot ? <BotBadge /> : null}
                {muted ? (
                  <span aria-hidden="true" className="flex shrink-0 text-[var(--muted)]">
                    <Icon name="bellOff" size={13} />
                  </span>
                ) : null}
                <span className="row-time ms-auto shrink-0 ps-2 text-xs text-[var(--muted)]">
                  {rowTime(time, Date.now())}
                </span>
              </div>
              <div className="row-sub flex items-center gap-1.5 text-[13px] leading-5">
                {line ? (
                  // A Bot's words about the chat: plain text, marked ✦, in the ink color.
                  <span data-now-line="" className="flex min-w-0 flex-1 items-center gap-1 text-[var(--ink)]">
                    <span aria-hidden="true" className="shrink-0 text-[var(--bot)]">
                      ✦
                    </span>
                    <span dir="auto" className="min-w-0 flex-1 truncate">
                      {line.text}
                    </span>
                  </span>
                ) : (
                  <span
                    // "Atlas waits for your OK" is our sentence, not the name's: the page's direction.
                    dir={p.tone === "warn" ? undefined : "auto"}
                    className={cn(
                      "truncate",
                      p.tone === "warn"
                        ? // The row's free width, not the text's: Android measures Arabic beside Latin too narrow and cuts it.
                          "min-w-0 flex-1 font-medium text-[var(--warn)]"
                        : p.tone === "accent"
                          ? "text-[var(--accent)]"
                          : "text-[var(--muted)]",
                    )}
                  >
                    {p.text}
                  </span>
                )}
                <span className="ms-auto flex shrink-0 items-center gap-1 ps-2">
                  {line?.needsMe ? (
                    <span className="rounded-full bg-[var(--warn-soft)] px-2 text-xs leading-5 font-semibold text-[var(--warn)]">
                      {t("home.you")}
                    </span>
                  ) : null}
                  {row.mentioned ? <Badge tone="mention" label={t("common.mentionsYou")} /> : null}
                  {row.type === "group" ? (
                    row.unreadRooms > 0 ? (
                      <Badge
                        count={row.unreadRooms}
                        tone={muted ? "muted" : "accent"}
                        label={t("home.roomsUnread", { count: row.unreadRooms })}
                      />
                    ) : null
                  ) : row.unread ? (
                    <Badge count={1} tone={muted ? "muted" : "accent"} label={t("common.unread")} />
                  ) : null}
                  {pinned && !unread && !row.mentioned ? (
                    <span aria-hidden="true" className="flex rotate-45 text-[var(--muted)]">
                      <Icon name="pin" size={14} />
                    </span>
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

/** Inside the search pill, at its end: which chats to show (All, Unread, Mentions, People, Groups, Bots). Lit while
 *  one is picked. Android draws the kit's menu card. */
const FilterButton = ({ kind, pick }: { kind: ListKind; pick: (k: ListKind) => void }) => {
  const label = kind === "all" ? t("filterChats") : `${t("filterChats")}: ${t(`listKind.${kind}`)}`
  const trigger = (
    <button
      type="button"
      aria-label={label}
      className={cn(
        "relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--hover)]",
        kind === "all" ? "text-[var(--ink-2)]" : "bg-[var(--accent-soft)] text-[var(--accent)]",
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
export const NewRow = ({ label = t("newChat") }: { label?: string }) => (
  <button
    type="button"
    aria-label={newWords(useSessionState().store)}
    onClick={() => setUi({ newOpen: true })}
    className="side-row mx-2 flex w-[calc(100%-1rem)] shrink-0 items-center gap-3 rounded-lg px-2 py-1.5 text-start"
  >
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--rule)] bg-[var(--surface-2)] text-[var(--ink)]">
      <Icon name="compose" size={18} />
    </span>
    <span className="rail-fade truncate text-sm font-semibold">{label}</span>
  </button>
)

/** Now, re-read when the next mute runs out, so the row, the folder tabs and the Chats badge count it again on time. */
export const useMuteClock = (home: ReadonlyArray<HomeRow>): number => {
  const [, tick] = useState(0)
  const now = Date.now()
  const next = home.reduce(
    (min, r) => (r.mutedUntil !== null && r.mutedUntil > now && r.mutedUntil < min ? r.mutedUntil : min),
    Number.POSITIVE_INFINITY,
  )
  useEffect(() => {
    // setTimeout caps at ~24.8 days; Forever (and anything that far) never fires here.
    const wait = next - Date.now()
    if (!Number.isFinite(next) || wait > 2_000_000_000) return
    const id = setTimeout(() => tick((n) => n + 1), Math.max(0, wait) + 50)
    return () => clearTimeout(id)
  }, [next])
  return now
}

type ListItem =
  | { readonly _tag: "chat"; readonly row: HomeRow; readonly pinned: boolean }
  | { readonly _tag: "channel"; readonly row: ChannelRow }

/** Pinned chats first, then chats and channels by their newest activity. */
export const mergeChannels = (
  rows: ReadonlyArray<{ readonly row: HomeRow; readonly pinned: boolean }>,
  channels: ReadonlyArray<ChannelRow>,
): ReadonlyArray<ListItem> => {
  const pinned = rows.filter((r) => r.pinned).map((r) => ({ _tag: "chat" as const, ...r }))
  const rest: Array<ListItem & { at: number }> = [
    ...rows.filter((r) => !r.pinned).map((r) => ({ _tag: "chat" as const, ...r, at: homeRowActivity(r.row) })),
    ...channels.map((row) => ({ _tag: "channel" as const, row, at: channelActivity(row) })),
  ]
  return [...pinned, ...rest.sort((a, b) => b.at - a.at)]
}

/** `rail`: closed to its photos (desktop). */
export const HomeList = ({ rail = false }: { rail?: boolean }) => {
  const { store, connection } = useSessionState()
  const route = useAppRoute()
  const mobile = useMobile()
  const [query, setQuery] = useState("")
  const [kind, setKind] = useState<ListKind>("all")
  // The story row folds into the stack beside the search once the list scrolls; back at the top it unfolds.
  const [folded, setFolded] = useState(false)
  // Ticks for story rings that expire; the mute clock ticks when a mute ends.
  const tick = useNow()
  const open = openConversationId(route, store, mobile)
  const q = query.trim().toLowerCase()
  const now = Math.max(tick, useMuteClock(store.home))
  // A folder deleted elsewhere falls back to All chats. The rail hides the tabs, search and filter: it shows All chats.
  const picked = useUi((u) => u.folderId)
  const folderId = rail ? null : (folderById(store, picked)?.id ?? null)
  // The filter narrows the open folder.
  const rows = folderRows(store, folderId, now).filter(
    ({ row: r }) => rail || (ofKind(r, kind) && (q === "" || homeRowTitle(r).toLowerCase().includes(q))),
  )
  // Channels set to Chats or Both sit among the chats by their newest post (pins stay on top).
  const channels = chatsChannelRows(store, folderId, now).filter(
    (r) => rail || (channelOfKind(r, kind) && (q === "" || r.channel.name.toLowerCase().includes(q))),
  )
  const items = mergeChannels(rows, channels)
  // Phone: swipe the list sideways for the next or previous folder.
  const order = [null, ...store.folders.folders.map((f) => f.id as string)]
  const swipe = useSwipeSideways(mobile && order.length > 1, (dir) => {
    const next = order[order.indexOf(folderId) + dir]
    if (next !== undefined) setUi({ folderId: next })
  })
  const isActive = (row: HomeRow) =>
    row.type === "group"
      ? (route._tag === "Group" || route._tag === "Room" || route._tag === "GroupChannel") &&
        route.groupId === row.group.id
      : open === row.conversation.id
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Top: the toggle, then search and its filter (no title: the list names itself). */}
      {mobile ? (
        // Phone: Telegram's top bar. A big accent title with New at the end, then a pill search holding the filter.
        <TabHeader
          title={t("tabs.chats")}
          action={
            <IconButton
              label={t("newWhat")}
              icon="compose"
              size={22}
              className="-me-2 h-11 w-11 rounded-full text-[var(--ink)]"
              onClick={() => setUi({ newOpen: true })}
            />
          }
        >
          <div className="flex items-center gap-2">
            <SearchField
              label={t("home.find")}
              value={query}
              onChange={setQuery}
              className="h-12 min-w-0 flex-1 gap-3 ps-4 pe-2"
              trailing={<FilterButton kind={kind} pick={setKind} />}
            />
            <StoryStack shown={folded} />
          </div>
        </TabHeader>
      ) : (
        <header className="list-head flex h-14 shrink-0 items-center gap-2 ps-[18px] pe-3">
          <SidebarToggle />
          <div className="rail-fade flex min-w-0 flex-1" inert={rail}>
            <SearchField
              label={t("home.find")}
              value={query}
              onChange={setQuery}
              className="min-w-0 flex-1"
              trailing={<FilterButton kind={kind} pick={setKind} />}
            />
          </div>
          {rail ? null : <StoryStack shown={folded} />}
        </header>
      )}
      {rail ? null : <StoryRow folded={folded} />}
      {rail ? null : (
        <div className={cn("rail-fade", mobile ? "-mt-1" : "")}>
          <FolderTabs store={store} folderId={folderId} now={now} />
        </div>
      )}
      {connection === "offline" ? (
        <p
          role="status"
          className="rail-fade mx-3 mb-2 rounded-md bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]"
        >
          {t("home.reconnecting")}
        </p>
      ) : null}
      <nav
        ref={swipe}
        aria-label={t("tabs.chats")}
        className="min-h-0 flex-1 overflow-y-auto pb-2"
        {...(process.env.ONE_PLATFORM === "android" ? { style: { paddingBottom: TAB_CLEARANCE } } : {})}
        onScroll={(e) => {
          // Fold only when the list still scrolls after the row's height goes to it: otherwise the scroll clamps to 0,
          // the row unfolds, and the list jumps back on every swipe.
          const { scrollTop: top, scrollHeight, clientHeight } = e.currentTarget
          if (!folded && top > 24 && scrollHeight - clientHeight > STORY_ROW_HEIGHT + 24) setFolded(true)
          else if (folded && top <= 1) setFolded(false)
        }}
      >
        {items.length === 0 ? (
          <p className="rail-fade px-6 py-10 text-center text-sm text-[var(--muted)]">
            {store.home.length === 0
              ? t("home.empty")
              : folderId !== null && q === "" && kind === "all"
                ? t("folders.noChats")
                : t("home.noMatch")}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {items.map((item) =>
              item._tag === "channel" ? (
                <ChannelListRow
                  key={item.row.channel.id}
                  row={item.row}
                  from="chats"
                  badge
                  active={route._tag === "Channel" && route.channelId === item.row.channel.id}
                />
              ) : (
                <Row
                  key={item.row.type === "group" ? item.row.group.id : item.row.conversation.id}
                  row={item.row}
                  active={isActive(item.row)}
                  mobile={mobile}
                  pinned={item.pinned}
                  folderId={folderId}
                  now={now}
                />
              ),
            )}
          </ul>
        )}
      </nav>
      {/* Bottom: New, above me. The phone has New in its top bar. */}
      {!mobile ? (
        <div className="shrink-0 py-1">
          <NewRow />
        </div>
      ) : null}
    </div>
  )
}

const Tab = (o: {
  href: string
  label: string
  active: boolean
  icon: ReactNode
  badge: number
  rail: boolean
  /** Something new, without a count (the Feed). */
  dot?: boolean
}) => (
  <Link href={o.href as never} asChild>
    <a
      href={o.href}
      aria-current={o.active ? "page" : undefined}
      aria-label={o.badge > 0 ? t("withUnread", { label: o.label, count: o.badge }) : o.label}
      className={cn(
        "relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]",
        o.active ? "font-semibold text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--ink)]",
      )}
    >
      <span
        className={cn(
          "relative flex h-7 w-12 items-center justify-center rounded-lg",
          o.active && "bg-[var(--accent-soft)]",
        )}
      >
        {o.icon}
        {o.dot && o.badge === 0 ? (
          <span
            aria-hidden="true"
            data-tab-dot=""
            className="absolute top-0 inset-e-2 h-2.5 w-2.5 rounded-full bg-[var(--accent)] ring-2 ring-[var(--bg)]"
          />
        ) : null}
        {o.badge > 0 ? (
          <span className="absolute -top-1 inset-e-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--accent-ink)] ring-2 ring-[var(--bg)]">
            {String(o.badge)}
          </span>
        ) : null}
      </span>
      {o.rail ? null : o.label}
    </a>
  </Link>
)

/** Which tab the route is under: Chats (chats, Groups, threads, channels opened there), Feed, Contacts or Settings. */
export const tabOf = (route: AppRoute): "chats" | "feed" | "contacts" | "settings" =>
  route._tag === "Contacts"
    ? "contacts"
    : route._tag === "Feed" || (route._tag === "Channel" && route.from === "feed")
      ? "feed"
      : settingsRoute(route) !== null
        ? "settings"
        : "chats"

/** The sidebar's tabs (Chats, Contacts, Settings; a workspace: Home, People, Settings) at its bottom, desktop and phone alike (native has Tabs). My photo
 *  is the Settings tab, with the account menu on a right click or a long press. `rail`: stacked, icons only. */
export const TabBar = ({ rail = false }: { rail?: boolean }) => {
  const { store } = useSessionState()
  const now = useMuteClock(store.home)
  const tab = tabOf(useAppRoute())
  const me = store.me
  const settings = (
    <Tab
      href={settingsHref()}
      label={t("tabs.settings")}
      active={tab === "settings"}
      icon={me ? <PersonAvatar person={me.person} size={22} dot={myDot(store, me)} /> : <Icon name="user" size={20} />}
      badge={0}
      rail={rail}
    />
  )
  return (
    <nav
      aria-label={t("main")}
      className={cn(
        "flex shrink-0 border-t border-[var(--rule)] max-md:bg-[var(--bg)]",
        rail ? "flex-col gap-1 py-1" : "px-1",
      )}
      style={rail ? { width: RAIL_WIDTH } : undefined}
    >
      <Tab
        href={homeHref}
        label={homeTab(store).label}
        active={tab === "chats"}
        icon={<Icon name={homeTab(store).icon} size={20} />}
        badge={
          homeUnread(store, now) +
          chatsChannelRows(store, null, now).filter((r) => r.unreadPosts > 0 && !channelMuted(r, now)).length
        }
        rail={rail}
      />
      {feedTabShown(store) ? (
        <Tab
          href={feedHref}
          label={t("feed.title")}
          active={tab === "feed"}
          icon={<Icon name="megaphone" size={20} />}
          badge={0}
          dot={feedUnread(store, null, now) > 0}
          rail={rail}
        />
      ) : null}
      <Tab
        href={contactsHref}
        label={peopleTab(store).label}
        active={tab === "contacts"}
        icon={<Icon name={peopleTab(store).icon} size={20} />}
        badge={0}
        rail={rail}
      />
      {me ? (
        <AccountMenu me={me} className="flex flex-1 outline-none">
          {settings}
        </AccountMenu>
      ) : (
        settings
      )}
    </nav>
  )
}
