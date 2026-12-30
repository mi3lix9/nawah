// The one shell, on the web, Android and iOS: four panes that stay mounted, and where each stands. The list with its
// tabs, an open Group's Rooms, the conversation (or page), and the side (a Thread, Threads, Pinned, Members). With one
// pane each slides over the last; with more they stand beside each other (./panes.ts has the rule). The address says
// what is open (./nav.ts); the panes only follow it.
import { feedTabShown, homeGroupId, isHomeGroup } from "@nawah/client"
import { router, Slot } from "one"
import {
  type ReactNode,
  startTransition,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { LiveRegion } from "../features/announce/LiveRegion.tsx"
import { BotThreadsPanel } from "../features/bot/chat/Threads.tsx"
import { CatchUpHost } from "../features/catchup/CatchUpHost.tsx"
import { botOfChat, isBotThreads } from "../features/bot/mode.ts"
import { Outbox } from "../features/conversation/composer/Outbox.tsx"
import { Details } from "../features/conversation/Details.tsx"
import { MemberCard } from "../features/conversation/MembersPanel.tsx"
import { PinsPanel } from "../features/conversation/pins/Pins.tsx"
import { TalkSkeleton } from "../features/conversation/TalkSkeleton.tsx"
import { BackPill, TopBar } from "../features/conversation/topbar.tsx"
import { chatWith } from "../features/profile/chat.ts"
import { PushAgent } from "../features/settings/push.ts"
import { ListPane } from "../features/shell/ListPane.tsx"
import { PaneResize } from "../features/shell/PaneResize.tsx"
import { useFindShortcut, useListShortcut } from "../features/shell/platform.ts"
import { closeFind, openFind } from "../features/shell/findState.ts"
import { RoomsSidebar } from "../features/shell/RoomsSidebar.tsx"
import { ROOTS, tabOf } from "../features/shell/TabBar.tsx"
import { type Tab, tabLabel } from "../features/shell/tabs.ts"
import { StoryHost } from "../features/stories/StoryHost.tsx"
import { ThreadPanel } from "../features/thread/ThreadPanel.tsx"
import { ThreadsPanel } from "../features/thread/threads.tsx"
import { t } from "../i18n.ts"
import { reducedMotion } from "../motion/index.ts"
import { fadeMs } from "@nawah/ui/tokens"
import { useSessionState } from "../session/provider.tsx"
import { cn } from "../ui/index.ts"
import { bindBack, bindHistory } from "./bindBack"
import { later, loadTheRest } from "./later.tsx"
import { MAX_LIST, MIN_LIST, MIN_SIDE, useLayout } from "./layout.ts"
import { useGroupLoad } from "./loads.ts"
import {
  arrived,
  back,
  closeSide,
  companyHref,
  groupOf,
  hasRooms,
  homeHref,
  inCompany,
  leavePane,
  openConversationId,
  popped,
  replace,
  roomHref,
  type Side,
  useAddress,
} from "./nav.ts"
import { type Page, pageOf } from "./pages.tsx"
import { OWN_SIDES, Pane, SIDES, Wallpaper } from "./Pane.tsx"
import { type PaneId, placePanes, wantOf } from "./panes.ts"
import { usePaneFocus } from "./paneFocus"
import { ShellContext } from "./shellContext.ts"
import { parentOf } from "./trail.ts"
import { getUi, setUi, useUi } from "./ui.ts"
import { usePaneMotion } from "./usePaneMotion.ts"

const web = process.env.ONE_PLATFORM === "web"

const ChannelSide = later(() => import("../features/channels/ChannelSide.tsx").then((m) => m.ChannelSide))
const SharedMediaPage = later(() => import("../features/media/SharedMediaPage.tsx").then((m) => m.SharedMediaPage))
const AllSheets = later(() => import("../features/group/SheetHost.tsx").then((m) => m.SheetHost))
/** From the first sheet on, it stays: they leave with a movement of their own. */
const SheetHost = () => {
  const asked = useUi((u) => u.sheet !== null || u.consent !== null || u.newOpen)
  const [some, setSome] = useState(asked)
  if (asked && !some) setSome(true)
  return some ? <AllSheets /> : null
}
/** The first screen stands and what it asked for has come. */
const QUIET = 2500

/** With one pane, a page that opens with a slide. On the web the browser plays the slide by itself (./glide.web.ts), so the page
 *  is drawn as soon as that has begun; when it only fades, once it is there. Natively both run on the one thread, and drawing
 *  a chat takes it for 200 ms and more: it is drawn when the slide is there to the eye (`smooth` is 98% there after 370 ms),
 *  or the slide would stand still on its way. Until then a chat shows bubbles in its messages' place. */
const SETTLING = 420
/** The bubbles stand under a bar that takes its own place, and over where the message box will be (Talk.tsx). */
const COMING = { top: 0, bottom: 68 }
/** Calls `ready` when the page may be drawn; returns how to call that off. */
const whenSettled = (ready: () => void) => {
  if (!web || reducedMotion()) {
    const timer = setTimeout(ready, reducedMotion() ? fadeMs : SETTLING)
    return () => clearTimeout(timer)
  }
  // The first frame hands the slide over; from the second on the page can take its time.
  let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(ready)))
  return () => cancelAnimationFrame(frame)
}

/** Whether what `key` names may be drawn now; without a key, whether what the closing pane keeps was drawn: a page that
 *  turns back before it was isn't drawn on its way out. */
const useSettled = (key: string | null, moving: boolean) => {
  const [ready, setReady] = useState(key)
  const drawn = useRef(false)
  useEffect(() => {
    if (ready === key) return
    if (key === null || !moving) return setReady(key)
    return whenSettled(() => startTransition(() => setReady(key)))
  }, [ready, key, moving])
  if (key !== null) drawn.current = ready === key || !moving
  return drawn.current
}

/** What a closing pane still shows until it is gone. */
const useKept = <A,>(now: A | null, moving: boolean): A | null => {
  const kept = useRef(now)
  if (now !== null) kept.current = now
  else if (!moving) kept.current = null
  return now ?? kept.current
}

/** Under this, a top bar joins its title and actions, and the pinned message takes a line of its own. */
const NARROW = 600

/** Ends what is only on this screen, not in the address. False when there is nothing to end. */
const endLocal = () => {
  const { selecting, picking, find } = getUi()
  if (selecting) setUi({ selecting: null })
  else if (picking) setUi({ picking: null })
  else if (find) closeFind()
  else return false
  return true
}

const sideKey = (side: Side) => (side._tag === "thread" ? `thread:${side.rootId}` : side._tag)

/** Loads the Group in the address and leaves it when it is gone. Nothing to draw. */
const GroupLoad = ({ groupId, roomId }: { groupId: string; roomId: string | undefined }) => {
  useGroupLoad(groupId, roomId)
  return null
}

/** A Bot's Threads are its chat's pages; anywhere else a Thread opens beside the conversation. */
const Threads = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  return isBotThreads(store, conversationId) ? (
    <BotThreadsPanel conversationId={conversationId} />
  ) : (
    <ThreadsPanel conversationId={conversationId} />
  )
}

const SidePane = ({
  side,
  conversationId,
  channelId,
}: {
  side: Side
  conversationId: string | null
  channelId: string | null
}) => {
  switch (side._tag) {
    case "thread":
      return <ThreadPanel key={side.rootId} rootId={side.rootId} />
    case "threads":
      return conversationId ? <Threads conversationId={conversationId} /> : null
    case "pins":
      return conversationId ? <PinsPanel /> : null
    case "members":
      return conversationId ? <Details conversationId={conversationId} /> : null
    case "media":
      return conversationId ? <SharedMediaPage key={conversationId} conversationId={conversationId} /> : null
    case "channel":
      return channelId ? <ChannelSide key={channelId} channelId={channelId} page={side.page} /> : null
  }
}

export const Shell = () => {
  const layout = useLayout()
  const { path, route, side } = useAddress()
  const { store, chats } = useSessionState()
  const listOpen = useUi((u) => u.listOpen)
  const membersOpen = useUi((u) => u.membersOpen)
  const gone = useUi((u) => u.missing)
  const teamRun = useUi((u) => u.teamRunPanel !== null)

  // Search stands in the list's place: with one pane the list comes back over what is open, which stays as it is.
  const finding = useUi((u) => u.find !== null)
  const single = layout.panes === 1
  const groupId = groupOf(route)
  const home = groupId !== null && isHomeGroup(store, groupId)
  const conversationId = openConversationId(route, store, single)
  const missing = gone !== null && (gone === groupId || gone === conversationId)
  const rooms = groupId !== null && !home && !missing && hasRooms(store, groupId)
  const bot = isBotThreads(store, conversationId)
  const page = pageOf(route, store, { single, conversationId, missing })

  const isRoom = conversationId !== null && store.conversations[conversationId]?.conversation.kind === "room"
  // ── the tab of the list ──
  const company = inCompany(route, store)
  const own = tabOf(route, company)
  /** On a wide screen another tab stands beside the open conversation, which stays. */
  const stays =
    company !== null &&
    !single &&
    (conversationId !== null || route._tag === "Channel" || route._tag === "GroupChannel")
  const picked = useUi((u) => u.listTab)
  const beside = stays && picked?.path === path && picked.tab !== own ? picked.tab : null
  /** These two are never a strip. */
  const besideWhole = beside === "contacts" || beside === "settings"
  // A workspace opens on the tab I used last.
  const lastTab = useUi((u) => u.lastTab)
  const opening = useRef(true)
  const opensOn =
    opening.current && company !== null && route._tag === "Home" && lastTab !== "chats"
      ? lastTab === null || (lastTab === "feed" && !feedTabShown(store))
        ? "company"
        : lastTab
      : null
  const tab = finding ? ((beside ?? own) === "company" ? "company" : "chats") : (beside ?? opensOn ?? own)

  // The list's button is in a chat's top bar, so the list only hides where there is one.
  const canHide = page?.kind === "chat"
  // Beside its page, the list of Group settings takes the whole list pane; with one pane the Rooms stay under it.
  const settings = route._tag === "GroupSettings" && !missing
  const wanted = wantOf(route, side, { rooms, home, missing, botThreads: bot })
  // An open Group's Rooms stand over the Chats, not over another tab.
  const address = beside === null ? wanted : { ...wanted, rooms: false }
  const open = finding ? { rooms: false, main: address.main && !single, side: address.side && !single } : address
  const want = { ...open, rooms: open.rooms && !(settings && !single) }
  const dock = isRoom && membersOpen
  const hidden = !listOpen && canHide && !finding && !besideWhole
  const placed = useMemo(
    () => placePanes(layout, want, { dock, hidden }),
    [layout, want.rooms, want.main, want.side, dock, hidden],
  )
  const { boxes, top, strip, closed, canDock, displaced } = placed
  const narrow = placed.mainWidth < NARROW

  useEffect(() => {
    const timer = setTimeout(() => void loadTheRest(), QUIET)
    return () => clearTimeout(timer)
  }, [])

  // ── where we are ──
  const drawn = useRef(false)
  useLayoutEffect(() => arrived({ path, route, side, rooms, company }), [path, route, side, rooms, company?.mine])
  useEffect(
    () =>
      bindHistory((already) => {
        drawn.current = already
        popped()
      }),
    [],
  )
  const motion = usePaneMotion(placed, layout, () => {
    const still = drawn.current
    drawn.current = false
    return still
  })
  const { moving } = motion

  // What the address says is open, for the screens that read one slice of it (./ui.ts). A Bot chat's open Thread is
  // the page itself and not in the address: it lasts as long as the chat.
  const chat = useRef(conversationId)
  useLayoutEffect(() => {
    const same = chat.current === conversationId
    chat.current = conversationId
    setUi((u) => {
      const thread = side?._tag === "thread" ? side.rootId : bot && same ? u.threadRootId : null
      const pins = side?._tag === "pins" || (side?._tag === "thread" && side.pins)
      return {
        threadRootId: thread,
        ...(thread === null ? { threadRename: null, teamRunPanel: null } : {}),
        threadsPanel:
          side?._tag !== "threads" || conversationId === null
            ? null
            : u.threadsPanel?.conversationId === conversationId
              ? u.threadsPanel
              : { conversationId, closed: false, query: "" },
        pinsPanel: pins ? { conversationId: conversationId ?? "", threadRootId: thread } : null,
        memberCard: null,
      }
    })
  }, [conversationId, side, bot])

  useEffect(() => {
    if (opensOn !== null) return void replace(ROOTS[opensOn])
    if (company === null) {
      // A link to a company's tab, on an open server.
      if (route._tag === "Company" && chats === "ready") void replace(homeHref)
      return
    }
    opening.current = false
    if (tab !== "settings" && !finding) setUi({ lastTab: tab })
  }, [opensOn, company === null, route._tag, chats, tab, finding])
  useEffect(() => {
    // Somewhere else the list shows that place's own tab.
    if (getUi().listTab !== null && getUi().listTab?.path !== path) setUi({ listTab: null })
  }, [path])
  // With one pane a workspace's main Group is its company tab.
  const mainAlone = home && route._tag === "Group" && single && !missing
  useEffect(() => {
    if (mainAlone) void replace(companyHref)
  }, [mainAlone])

  // A Group opened beside its list opens on its first Room, and a workspace's company tab on my last one: the address
  // says so, and folding the window keeps the conversation. Only on arriving: widening the window moves nobody.
  const arrival = useRef({ path: "", single })
  if (arrival.current.path !== path) arrival.current = { path, single }
  const landing =
    !single && !arrival.current.single && conversationId !== null && side === null
      ? route._tag === "Group"
        ? route.groupId
        : route._tag === "Company"
          ? homeGroupId(store)
          : null
      : null
  const landingRoom =
    landing === null
      ? undefined
      : store.groups[landing]?.rooms.find((r) => r.room.conversationId === conversationId)?.room.id
  useEffect(() => {
    if (landing !== null && landingRoom !== undefined) void replace(roomHref(landing, landingRoom))
  }, [landing, landingRoom])
  const lastRoomId = home && route._tag === "Room" ? route.roomId : null
  useEffect(() => {
    if (lastRoomId !== null) setUi({ lastRoomId })
  }, [lastRoomId])

  // ── Back ──
  const parent = parentOf(route, side, path, rooms, company)
  const selecting = useUi((u) => u.selecting !== null || u.picking !== null || u.find !== null)
  const goesBack = selecting || (web ? (single ? top !== "list" : side !== null) : parent !== null)
  useEffect(
    // Escape and the system's Back end a selection, then the search, first.
    () => (goesBack ? bindBack(() => endLocal() || back()) : undefined),
    [goesBack],
  )
  useEffect(() => {
    // The system's Back leaves the app from the first screen, not through what I saw before.
    if (!web && parent === null && router.canGoBack()) router.clearHistory()
  }, [parent])
  usePaneFocus(top, layout.panes)

  const listShown = !single && !closed && !displaced
  const sideWidth = placed.side?.width ?? 0
  const toggleList = () => {
    if (besideWhole) return setUi({ listTab: null, listOpen: false })
    if (displaced) closeSide()
    setUi({ listOpen: displaced || !getUi().listOpen })
  }
  useListShortcut(toggleList)
  useFindShortcut(openFind)

  // ── what each pane holds ──
  const shownSide: Side | null = want.side ? side : boxes.side.shown ? { _tag: "members" } : null
  // Beside the list a page takes the other's place without a movement. It is built while the old one still stands, in
  // pieces between the frames, and the pressed row is marked at once.
  const next = useDeferredValue(page)
  const pageKept = useKept<Page>(single || page === null || next === null ? page : next, moving)
  const sideKept = useKept<Side>(shownSide, moving)
  const roomsNow = useMemo(
    () => (want.rooms && open.rooms && groupId !== null ? { group: groupId } : null),
    [want.rooms, open.rooms, groupId],
  )
  const roomsKept = useKept(roomsNow, moving)
  const pageReady = useSettled(page?.key ?? null, moving && single)
  const sideReady = useSettled(shownSide ? sideKey(shownSide) : null, moving)

  const covered = (id: PaneId) => single && boxes[id].shown && id !== top
  const pane = (id: PaneId) => ({ id, single, motion, box: boxes[id], covered: covered(id), onLeave: leavePane })
  const showTab = (next: Tab) => {
    // The Feed is what stands in the conversation's place.
    if (!stays || next === "feed") return false
    setUi({ listTab: next === own ? null : { path, tab: next } })
    return true
  }
  const context = useMemo(
    () => ({ single, listShown, toggleList, canDock, narrow, sideWidth, stays, showTab }),
    // `toggleList` reads only `displaced` and `besideWhole`, `showTab` the last three.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [single, listShown, canDock, narrow, sideWidth, displaced, besideWhole, stays, own, path],
  )
  const roomsLabel = roomsKept?.group
    ? t("groupRooms", { name: store.groups[roomsKept.group]?.group.name ?? "" })
    : t("groupRooms", { name: "" })

  return (
    <ShellContext value={context}>
      <div
        className="relative flex h-full min-h-0 flex-1 flex-col overflow-clip"
        style={OWN_SIDES && single ? {} : SIDES}
      >
        {/* With one pane the list's own covers it; natively its pictures would still cost what they cost. */}
        {!web && single ? null : <Wallpaper />}
        {groupId !== null ? (
          <GroupLoad groupId={groupId} roomId={route._tag === "Room" ? route.roomId : undefined} />
        ) : null}
        <div className="relative min-h-0 flex-1">
          <Pane {...pane("list")} label={tabLabel(tab, store)} ground="glass" grip={false}>
            <ListPane
              tab={tab}
              strip={strip}
              closed={closed}
              width={layout.listWidth}
              settingsOf={settings && !single && !finding ? groupId : null}
            />
          </Pane>
          <Pane
            {...pane("rooms")}
            label={roomsLabel}
            ground={strip ? "inside" : "glass"}
            grip={single && boxes.rooms.shown && top === "rooms"}
          >
            {roomsKept?.group ? <RoomsSidebar groupId={roomsKept.group} /> : null}
          </Pane>
          <Pane
            {...pane("main")}
            label={undefined}
            // On a phone a note's glass goes to the edges, under the clock and the home bar.
            ground={
              (pageKept?.kind === "pane" || (!web && pageKept?.kind === "empty")) && single
                ? "glass"
                : onCard(pageKept)
                  ? "page"
                  : "none"
            }
            grip={single && boxes.main.shown && top === "main"}
          >
            {pageKept && pageReady ? (
              <PageFrame key={pageKept.key} card={onCard(pageKept) && !(pageKept.kind === "pane" && single)}>
                {pageKept.node}
              </PageFrame>
            ) : pageKept?.kind === "chat" ? (
              // The slide carries the chat's name; its messages come as it lands.
              <>
                <TopBar
                  back={<BackPill />}
                  title={<h1 className="m-0 min-w-0 flex-1 truncate ps-3 text-name font-semibold">{pageKept.title}</h1>}
                  actions={null}
                />
                {!web && pageKept.key.startsWith("c:") ? <TalkSkeleton insets={COMING} quiet /> : null}
              </>
            ) : null}
          </Pane>
          <Pane
            {...pane("side")}
            label={sideLabel(sideKept)}
            // A Thread is a chat: over the wallpaper, like the one it is in.
            ground={sideKept?._tag === "thread" && !sideKept.pins && !teamRun ? "none" : "glass"}
            grip={single && boxes.side.shown && top === "side"}
          >
            {sideKept && sideReady ? (
              <SidePane
                side={sideKept}
                conversationId={conversationId ?? (route._tag === "Person" ? chatWith(store, route.personId) : null)}
                channelId={"channelId" in route ? route.channelId : null}
              />
            ) : !web && sideKept?._tag === "thread" && !sideKept.pins ? (
              <>
                <TopBar back={<BackPill />} title={null} actions={null} />
                <TalkSkeleton insets={COMING} quiet />
              </>
            ) : null}
          </Pane>
          {/* After the panes, or the conversation would lie over them; there while the panes move, or they would lose
              the keyboard at every step. */}
          {layout.size === "large" && listShown ? (
            <PaneResize
              pane="list"
              label={t("resizeList")}
              width={layout.listWidth}
              min={MIN_LIST}
              max={MAX_LIST}
              onResize={(listWidth) => setUi({ listWidth })}
            />
          ) : null}
          {placed.side ? (
            <PaneResize
              pane="side"
              label={t("resizeThread")}
              width={placed.side.width}
              min={MIN_SIDE}
              max={placed.side.max}
              onResize={(width) => setUi({ sideWidth: width })}
            />
          ) : null}
        </div>
        {conversationId ? <MemberCard conversationId={conversationId} /> : null}
        <Outbox />
        <SheetHost />
        <PushAgent />
        <LiveRegion />
        <StoryHost />
        <CatchUpHost />
        {/* The router's own outlet: every route is drawn above, so it holds nothing, but the router needs it mounted. */}
        <Slot />
      </div>
    </ShellContext>
  )
}

const sideLabel = (side: Side | null) =>
  side?._tag === "channel"
    ? t("channel.one")
    : side?._tag === "media"
      ? t("media.shared")
      : side?._tag === "members"
        ? t("details.title")
        : side?._tag === "pins"
          ? t("pins.titleBare")
          : side?._tag === "threads"
            ? t("threads.title")
            : t("title.thread")

const onCard = (page: Page | null) => page?.kind === "card" || page?.kind === "pane"

const PageFrame = ({ card, children }: { card: boolean; children: ReactNode }) => (
  <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", card && "page-card")}>{children}</div>
)
