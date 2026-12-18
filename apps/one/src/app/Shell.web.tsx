// Port of apps/web/src/shell/view.ts: the web layout around the routed page (`children`, the main pane).
// Desktop (≥ 768px): the chat list (or its rail) + a second column (rooms, Settings) in one glass card, the main pane,
// then the thread and members panels. Phone: the one pane `data-show` names (styles in app.css), plus the bottom bar.
import { clsx } from "clsx"
import { usePathname } from "one"
import { type CSSProperties, type ReactNode, useState } from "react"
import { BotThreadsSidebar } from "../features/bot/chat.tsx"
import { botOfChat, isBotThreads } from "../features/bot/mode.ts"
import { MembersPanel } from "../features/conversation/MembersPanel.tsx"
import { SheetHost } from "../features/group/SheetHost.tsx"
import { SettingsNav } from "../features/settings/SettingsNav.tsx"
import { BottomBar, HomeList } from "../features/shell/HomeList.tsx"
import { RoomsSidebar } from "../features/shell/RoomsSidebar.tsx"
import { ThreadPanel } from "../features/thread/ThreadPanel.tsx"
import { t } from "../i18n.ts"
import { useSessionState } from "../session/provider.tsx"
import { dir } from "./appearance.ts"
import { useMobile } from "./mobile.ts"
import { type AppRoute, multiRoomGroup, openConversationId, settingsRoute, useAppRoute } from "./nav.ts"
import { setUi, useUi } from "./ui.ts"

/** The chat list's rail: avatars only, centered (8 + 8 + 40 + 8 + 8), Discord's width. */
export const RAIL_WIDTH = 72
/** A column beside the rail (rooms, Bot threads, Settings): rail + column = the pinned list's width (desktop). */
const COLUMN = "flex min-h-0 w-64 shrink-0 flex-col md:w-[calc(var(--list-w)-72px)]"
const MIN_LIST = 260
const MAX_LIST = 480

/** Which single pane a phone shows (SPEC §10.3: stacked screens). */
const mobilePane = (route: AppRoute, multiRoom: boolean, thread: boolean, botThreads: boolean) => {
  // A threads-mode Bot chat shows its threads, start screen and open thread all in the main pane.
  if (botThreads) return "main"
  if (thread) return "thread"
  switch (route._tag) {
    case "Home":
      return "list"
    case "Group":
      return multiRoom ? "rooms" : "main"
    // The Settings list is the card's second column; a Settings page is the main pane.
    case "Settings":
    case "Me":
      return "rooms"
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
  const listPinned = useUi((u) => u.listPinned)
  const groupListOpen = useUi((u) => u.groupListOpen)
  const threadRootId = useUi((u) => u.threadRootId)
  const [dragging, setDragging] = useState(false)

  const group = multiRoomGroup(route, store)
  const open = openConversationId(route, store, mobile)
  const settings = settingsRoute(route)
  const botThreads = isBotThreads(store, open)
  // On a wide screen the list shrinks to its rail on every page but the list itself, unless kept open.
  const collapsed = !mobile && !(group ? groupListOpen : listPinned) && route._tag !== "Home"
  const plainPage = ["Settings", "SettingsPage", "Me", "Join"].includes(route._tag)

  const listPanes = (
    <>
      {/* The chat list: full width on the list itself or when pinned; otherwise an avatar rail that peeks open over
          the page on hover or keyboard focus, without moving the page. */}
      <aside
        aria-label={t("tabs.chats")}
        data-pane="list"
        data-rail={collapsed ? "collapsed" : "open"}
        className={clsx("sidebar relative z-20 flex min-h-0 shrink-0 flex-col", dragging && "sidebar-still")}
        style={{ width: collapsed ? RAIL_WIDTH : listWidth }}
      >
        <div className="sidebar-panel absolute inset-y-0 start-0 flex flex-col overflow-hidden bg-[var(--surface)] max-md:border-e max-md:border-[var(--rule)]">
          <div className="sidebar-inner flex min-h-0 flex-1 flex-col">
            <HomeList rail={collapsed} />
            <div className="md:hidden">
              <BottomBar />
            </div>
          </div>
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
          collapsed && "hidden",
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

  // Every page uses one card, so the sidebar looks the same everywhere: a 72px rail, and a second column (if any)
  // that makes rail + column the pinned list's width. On the phone the card steps aside (display: contents).
  const card = (side: ReactNode) => (
    <div className="group-card enter-slide" style={{ "--list-w": `${listWidth}px` } as CSSProperties}>
      <div className="group-card-body">
        {listPanes}
        {side}
      </div>
    </div>
  )

  return (
    <div className="chat-wallpaper flex h-full min-h-0 flex-col overflow-clip">
      <div
        data-show={mobilePane(route, group !== undefined, threadRootId !== null, botThreads)}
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
            : settings
              ? card(
                  <aside
                    aria-label={t("tabs.settings")}
                    data-pane="rooms"
                    className={clsx(COLUMN, "max-md:bg-[var(--bg)]")}
                  >
                    <SettingsNav />
                    {settings.page === null ? (
                      <div className="md:hidden">
                        <BottomBar />
                      </div>
                    ) : null}
                  </aside>,
                )
              : card(null)}
        <main data-pane="main" className={clsx("flex min-h-0 min-w-0 flex-1 flex-col", plainPage && "page-card")}>
          {/* Keyed by page, so each page fades up once as it opens; updates within a page don't replay it. */}
          <div key={pathname} className="enter-rise flex min-h-0 min-w-0 flex-1 flex-col">
            {children}
          </div>
          {route._tag === "Home" ? (
            <div className="md:hidden">
              <BottomBar />
            </div>
          ) : null}
        </main>
        {threadRootId && !botThreads ? <ThreadPanel rootId={threadRootId} /> : null}
        {open ? <MembersPanel conversationId={open} /> : null}
      </div>
      <SheetHost />
    </div>
  )
}
