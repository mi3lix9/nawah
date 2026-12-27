// A workspace's one list, in place of the chat list and the rooms column (specs/server-owner/SPEC.md §8): the company
// and its menu, a search over rooms, people and Bots, the Sections with their rooms, then Chats. Desktop: the sidebar
// (closed, a rail of room icons and chat photos). Phone and native: the whole Home screen.
import {
  can,
  chatMatches,
  chatsChannelRows,
  type GroupView,
  membersWithoutChat,
  orderedRooms,
  searchWords,
  workspaceChats,
} from "@nawah/client"
import { Link } from "one"
import { useState } from "react"
import { useLayout, useMobile } from "../../app/layout.ts"
import { STRIP } from "../../app/panes.ts"
import { openConversationId, openGroupSettings, roomHref, useAppRoute } from "../../app/nav.ts"
import { openSheet, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon, IconButton, Menu, type MenuItem, Tooltip, SearchPill, KeepLive } from "../../ui/index.ts"
import { ChannelListRow } from "../channels/ChannelListRow.tsx"
import { RoomGlyph } from "../group/RoomIcon.tsx"
import { useNow } from "../stories/data.ts"
import { StoryRow } from "../stories/StoryRow.tsx"
import { GroupAvatar } from "./avatars.tsx"
import { useGroupMembers, useHomeGroup } from "./home.ts"
import { useMuteClock } from "./clock.ts"
import { ChatRow } from "./ChatRow.tsx"
import { FindField } from "./FindField.tsx"
import { FindPage } from "./FindPage.tsx"
import { mergeChannels } from "./HomeList.tsx"
import { NeedCard } from "./NeedCard.tsx"
import { ConnectionBar, DndBar } from "./StatusBars.tsx"
import { BotRow, PersonRow } from "./PeopleList.tsx"
import { FoldHead, GroupRooms } from "./RoomsSidebar.tsx"
import { useListTop } from "./listTop.ts"
import { type Rail, TabHeader } from "./TabHeader.tsx"

/** The server's logo, or the Group's photo without one (or when it doesn't load). */
const CompanyLogo = ({ view, size }: { view: GroupView; size: number }) => {
  const { logoUrl } = useSessionState().store.server.rules
  const [broken, setBroken] = useState(false)
  return logoUrl && !broken ? (
    <img
      src={logoUrl}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-lg object-contain"
      style={{ width: size, height: size }}
      onError={() => setBroken(true)}
    />
  ) : (
    <GroupAvatar group={view.group} size={size} />
  )
}

/** The company at the top: a tap opens Group settings and, for who may, Invite people. */
const Company = ({ view }: { view: GroupView }) => {
  const mobile = useMobile()
  const items: ReadonlyArray<MenuItem> = [
    { value: "settings", label: t("settings.title"), icon: "gear" },
    ...(can(view.myPermissions, "CreateInvites")
      ? [{ value: "invite", label: t("group.invite"), icon: "userPlus" as const }]
      : []),
  ]
  return (
    <Menu
      label={t("ws.menu", { name: view.group.name })}
      align="start"
      items={items}
      onPick={(v) =>
        v === "invite" ? openSheet({ _tag: "AddMembers", groupId: view.group.id }) : openGroupSettings(view.group.id)
      }
      trigger={
        <button
          type="button"
          aria-label={t("ws.menu", { name: view.group.name })}
          className={cn(
            "flex max-w-full min-w-0 items-center rounded-lg text-start text-[var(--ink)]",
            mobile
              ? "gap-3 text-[24px] font-bold tracking-[-0.02em]"
              : "gap-2.5 px-1.5 py-1 text-[15px] font-semibold hover:bg-[var(--hover)]",
          )}
        >
          <CompanyLogo view={view} size={mobile ? 36 : 28} />
          <span dir="auto" className="truncate">
            {view.group.name}
          </span>
          <span className="flex shrink-0 text-[var(--muted)]">
            <Icon name="chevronDown" size={mobile ? 20 : 16} />
          </span>
        </button>
      }
    />
  )
}

/** The closed sidebar's rooms: each room's icon on a tile, shaped like the chat photos under them. */
const RailRooms = ({ view, open }: { view: GroupView; open: string | null }) => (
  <ul className="flex flex-col gap-1 border-b border-[var(--rule)] pb-2" style={{ width: STRIP }}>
    {orderedRooms(view).map((r) => {
      const href = roomHref(view.group.id, r.room.id)
      return (
        <li key={r.room.id}>
          <Tooltip label={r.room.name} side="inline-end">
            <Link href={href as never} asChild>
              <a
                href={href}
                aria-label={[
                  `#${r.room.name}`,
                  r.mentioned ? t("common.mentionsYou") : null,
                  r.unread ? t("common.unread") : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
                aria-current={open === r.room.conversationId ? "page" : undefined}
                data-unread={r.unread ? "" : undefined}
                className="side-row relative mx-2 flex rounded-lg px-2 py-1"
              >
                <span className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-2)] text-[var(--ink-2)]">
                  <RoomGlyph icon={r.room.icon} kind={r.room.kind} size={18} />
                  {r.mentioned ? (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -inset-e-0.5 h-3 w-3 rounded-full bg-[var(--mention)] ring-2 ring-[var(--surface)]"
                    />
                  ) : null}
                </span>
              </a>
            </Link>
          </Tooltip>
        </li>
      )
    })}
  </ul>
)

/** `rail`: closed to its icons and photos (desktop). */
export const WorkspaceList = ({ rail }: { rail: Rail }) => {
  const top = useListTop("chats")
  const { store, connection } = useSessionState()
  const route = useAppRoute()
  const { size, panes } = useLayout()
  const mobile = panes === 1
  const view = useHomeGroup()
  const members = useGroupMembers(view)
  const [query, setQuery] = useState("")
  const [folded, setFolded] = useState(false)
  const now = Math.max(useNow(), useMuteClock(store.home))
  const open = openConversationId(route, store, mobile)
  // The rail hides the search, so it shows everything.
  const find = rail ? "" : searchWords(query)
  const chats = mergeChannels(
    workspaceChats(store)
      .filter((row) => chatMatches(row, find))
      .map((row) => ({ row, pinned: false })),
    chatsChannelRows(store, null, now).filter((r) => r.channel.name.toLowerCase().includes(find)),
  )
  const more = find !== "" && members ? membersWithoutChat(store, members, find) : { people: [], bots: [] }
  const found = chats.length + more.people.length + more.bots.length
  const roomFound =
    view !== undefined &&
    (view.rooms.some((r) => r.room.name.toLowerCase().includes(find)) ||
      (store.server.rules.channels && view.channelLinks.some((l) => l.channel.name.toLowerCase().includes(find))))
  const showChats = rail || find !== "" || !folded
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TabHeader
        titled
        title={view ? <Company view={view} /> : t("tabs.home")}
        rail={rail}
        action={
          <IconButton
            label={t("title.new")}
            icon="compose"
            size={22}
            className="-me-2 h-11 w-11 rounded-full text-[var(--ink)]"
            onClick={() => setUi({ newOpen: true })}
          />
        }
      >
        <SearchPill label={t("ws.find")} value={query} onChange={setQuery} className="flex-1" />
      </TabHeader>
      {rail || size === "short" ? null : <StoryRow folded={false} />}
      {connection === "offline" ? (
        <p
          role="status"
          className="rail-fade mx-3 mb-2 rounded-md bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]"
        >
          {t("home.reconnecting")}
        </p>
      ) : null}
      <nav ref={top} aria-label={t("tabs.home")} className="min-h-0 flex-1 overflow-y-auto pb-2">
        <KeepLive />
        {view === undefined ? null : rail ? (
          <RailRooms view={view} open={open} />
        ) : (
          <div className={mobile ? "px-1" : undefined}>
            <GroupRooms view={view} find={find} />
          </div>
        )}
        {find !== "" && found === 0 ? (
          roomFound ? null : (
            <p className="px-6 py-10 text-center text-sm text-[var(--muted)]">{t("home.noMatch")}</p>
          )
        ) : (
          <section aria-label={t("tabs.chats")} className={rail ? "pt-2" : undefined}>
            {rail ? null : (
              <div className={mobile ? "px-1" : undefined}>
                <FoldHead name={t("tabs.chats")} folded={!showChats} toggle={() => setFolded((f) => !f)} />
              </div>
            )}
            {!showChats ? null : found === 0 ? (
              <p className="rail-fade px-4 py-2 text-sm text-[var(--muted)]">{t("ws.noChats")}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {chats.map((item) =>
                  item._tag === "channel" ? (
                    <ChannelListRow
                      key={item.row.channel.id}
                      row={item.row}
                      from="chats"
                      badge
                      active={route._tag === "Channel" && route.channelId === item.row.channel.id}
                    />
                  ) : item.row.type === "conversation" ? (
                    <ChatRow
                      key={item.row.conversation.id}
                      row={item.row}
                      active={open === item.row.conversation.id}
                      touch={!rail}
                      picked={null}
                      pinned={false}
                      folderId={null}
                      now={now}
                    />
                  ) : null,
                )}
                {more.people.map((p) => (
                  <PersonRow key={p.person.id} p={p} />
                ))}
                {more.bots.map((b) => (
                  <BotRow key={b.bot.id} b={b} />
                ))}
              </ul>
            )}
          </section>
        )}
      </nav>
    </div>
  )
}
