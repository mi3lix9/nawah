// Port of apps/web/src/shell/view.ts: the web layout around the routed page (`children`, the main pane).
// Desktop (≥ 768px): the sidebar (Chats, Contacts or Settings, its tabs at the bottom; Chats closes to a rail of chat
// photos) + a second column (rooms) in one glass card, the main pane, then the thread and members panels. A workspace
// has no rooms column: its one list holds the rooms and the chats. Phone: the one pane `data-show` names (styles in app.css).
import { homeGroupId, isWorkspace } from "@nawah/client"
import { clsx } from "clsx"
import { usePathname } from "one"
import { type ReactNode, useEffect, useState } from "react"
import { BotThreadsSidebar } from "../features/bot/chat.tsx"
import { botOfChat, isBotThreads } from "../features/bot/mode.ts"
import { MembersPanel } from "../features/conversation/MembersPanel.tsx"
import { ThreadsPanel } from "../features/thread/threads.tsx"
import { PinsPanel } from "../features/conversation/pins/Pins.tsx"
import { SheetHost } from "../features/group/SheetHost.tsx"
import { StoryHost } from "../features/stories/StoryHost.tsx"
import { SettingsNav } from "../features/settings/SettingsNav.tsx"
import { ContactsList } from "../features/shell/ContactsList.tsx"
import { HomeList, RAIL_WIDTH, TabBar, tabOf } from "../features/shell/HomeList.tsx"
import { PeopleList } from "../features/shell/PeopleList.tsx"
import { homeTab, peopleTab } from "../features/shell/tabs.ts"
import { WorkspaceList } from "../features/shell/WorkspaceList.tsx"
import { FeedList } from "../features/channels/Feed.tsx"
import { useListShortcut } from "../features/shell/platform.ts"
import { RoomsSidebar } from "../features/shell/RoomsSidebar.tsx"
import { toggleSidebar } from "../features/shell/SidebarToggle.tsx"
import { ThreadPanel } from "../features/thread/ThreadPanel.tsx"
import { t } from "../i18n.ts"
import { useSessionState } from "../session/provider.tsx"
import { dir } from "./appearance.ts"
import { useMobile } from "./mobile.ts"
import { type AppRoute, multiRoomGroup, openConversationId, useAppRoute } from "./nav.ts"
import { setUi, useUi } from "./ui.ts"

/** A column beside the list (rooms, Bot threads). */
const COLUMN = "flex min-h-0 w-64 shrink-0 flex-col md:w-[272px]"
const MIN_LIST = 260
const MAX_LIST = 480

/** Which single pane a phone shows (SPEC §10.3: stacked screens). */
const mobilePane = (route: AppRoute, multiRoom: boolean, thread: boolean, botThreads: boolean) => {
  // A threads-mode Bot chat shows its threads, start screen and open thread all in the main pane.
  if (botThreads) return "main"
  if (thread) return "thread"
  switch (route._tag) {
    case "Home":
    case "Feed":
      return "list"
    case "Group":
      return multiRoom ? "rooms" : "main"
    // The Contacts and Settings lists are the sidebar; a Settings page is the main pane.
    case "Contacts":
    case "Settings":
    case "Me":
      return "list"
    default:
      return "main"
  }
}

const resize = (width: number) => setUi({ listWidth: Math.round(Math.min(MAX_LIST, Math.max(MIN_LIST, width))) })
/** Pointer x from the inline-start edge: the list sits on the right in RTL. */
const fromStart = (x: number) => (dir === "rtl" ? innerWidth - x : x)

export const Shell = ({ children }: { children: ReactNode }) => {
  const route = useAppRoute()
  const pathname = usePathname()
  const { store } = useSessionState()
  const mobile = useMobile()
  const listWidth = useUi((u) => u.listWidth)
  const listOpen = useUi((u) => u.listOpen)
  const threadRootId = useUi((u) => u.threadRootId)
  const [dragging, setDragging] = useState(false)
  useListShortcut(toggleSidebar)

  const workspace = isWorkspace(store)
  const group = workspace ? undefined : multiRoomGroup(route, store)
  // A workspace's Home opens again with the room I was in.
  const lastRoomId = workspace && route._tag === "Room" ? route.roomId : null
  useEffect(() => {
    if (lastRoomId !== null) setUi({ lastRoomId })
  }, [lastRoomId])
  const open = openConversationId(route, store, mobile)
  const tab = tabOf(route)
  const botThreads = isBotThreads(store, open)
  // Closed (desktop): the chat list narrows to its rail of photos; the width animates either way. Contacts and
  // Settings always show open.
  const rail = !mobile && !listOpen && tab === "chats"
  const plainPage = ["Settings", "SettingsPage", "Me", "Join", "ChannelInvite"].includes(route._tag)

  const listPanes = (
    <>
      <aside
        aria-label={
          tab === "contacts"
            ? peopleTab(store).label
            : tab === "settings"
              ? t("tabs.settings")
              : tab === "feed"
                ? t("feed.title")
                : homeTab(store).label
        }
        data-pane="list"
        data-rail={rail ? "" : undefined}
        className={clsx(
          "list-pane relative z-20 flex min-h-0 shrink-0 flex-col overflow-hidden max-md:border-e max-md:border-[var(--rule)] max-md:bg-[var(--glass-bg)] max-md:[backdrop-filter:var(--glass-blur)]",
          dragging && "list-still",
        )}
        style={{ width: rail ? RAIL_WIDTH : listWidth }}
      >
        {/* Laid out at the open width, so nothing reflows while the pane animates; the pane clips it. */}
        <div className="flex min-h-0 flex-1 flex-col" style={mobile ? undefined : { width: listWidth }}>
          {tab === "settings" ? (
            <SettingsNav />
          ) : tab === "contacts" ? (
            workspace ? (
              <PeopleList />
            ) : (
              <ContactsList />
            )
          ) : tab === "feed" ? (
            <FeedList />
          ) : workspace ? (
            <WorkspaceList rail={rail} />
          ) : (
            <HomeList rail={rail} />
          )}
          <TabBar rail={rail} />
        </div>
      </aside>
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={t("resizeList")}
        aria-valuenow={listWidth}
        aria-valuemin={MIN_LIST}
        aria-valuemax={MAX_LIST}
        className={clsx(
          "relative z-20 -ms-1 w-2 shrink-0 cursor-col-resize hover:bg-[var(--accent-soft)] max-md:hidden",
          rail && "hidden",
          dragging && "bg-[var(--accent-soft)]",
        )}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setDragging(true)
        }}
        onPointerMove={(e) => dragging && resize(fromStart(e.clientX))}
        onPointerUp={() => setDragging(false)}
        onKeyDown={(k) => {
          if (k.key === "ArrowLeft" || k.key === "ArrowRight")
            resize(listWidth + ((k.key === "ArrowRight") === (dir === "ltr") ? 20 : -20))
        }}
      />
    </>
  )

  // Every page uses one card: the list (or its rail), then a second column (if any). On the phone the card steps aside
  // (display: contents).
  const card = (side: ReactNode) => (
    <div className="group-card enter-slide">
      <div className="group-card-body">
        {listPanes}
        {side}
      </div>
    </div>
  )

  return (
    <div className="chat-wallpaper flex h-full min-h-0 flex-col overflow-clip">
      <div
        data-show={
          // A workspace's Group is Home on a phone.
          route._tag === "Group" && route.groupId === homeGroupId(store) && threadRootId === null
            ? "list"
            : mobilePane(route, group !== undefined, threadRootId !== null, botThreads)
        }
        className={clsx("flex min-h-0 flex-1", dragging && "cursor-col-resize select-none")}
      >
        {group
          ? card(
              <aside
                aria-label={t("groupRooms", { name: group.group.name })}
                data-pane="rooms"
                className={clsx(COLUMN, "max-md:bg-[var(--glass-bg)] max-md:backdrop-blur-xl")}
              >
                <RoomsSidebar groupId={group.group.id} />
              </aside>,
            )
          : botThreads && open
            ? // A threads-mode Bot chat: its threads beside the rail (desktop; the phone shows them in the main pane).
              card(
                <aside
                  aria-label={t("botChat.threadsOf", { name: botOfChat(store, open)?.bot.displayName ?? "" })}
                  data-pane="rooms"
                  className={clsx(COLUMN, "max-md:hidden")}
                >
                  <BotThreadsSidebar conversationId={open} />
                </aside>,
              )
            : card(null)}
        <main data-pane="main" className={clsx("flex min-h-0 min-w-0 flex-1 flex-col", plainPage && "page-card")}>
          {/* Keyed by page, so each page fades up once as it opens; updates within a page don't replay it. */}
          <div key={pathname} className="enter-rise flex min-h-0 min-w-0 flex-1 flex-col">
            {children}
          </div>
        </main>
        {threadRootId && !botThreads ? <ThreadPanel rootId={threadRootId} /> : null}
        {open ? <ThreadsPanel conversationId={open} /> : null}
        {open ? <PinsPanel conversationId={open} /> : null}
        {open ? <MembersPanel conversationId={open} /> : null}
      </div>
      <SheetHost />
      <StoryHost />
    </div>
  )
}
