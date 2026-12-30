// What the conversation pane shows for an address: every route's page, in one place. The Shell draws it, not the
// router's Slot, so a page stays while its pane slides away and a conversation survives a change of address (a Room
// opened from its Group's list, a Thread opened beside it).
import { channelById, groupOfConversation, homeRowTitle, type Store } from "@nawah/client"
import { type ReactNode, useEffect, useState } from "react"
import { EmptyPane } from "../features/conversation/EmptyPane.tsx"
import { NobodyPicked } from "../features/contacts/NobodyPicked.tsx"
import { ConversationPane } from "../features/conversation/ConversationPane.tsx"
import { GroupGone, RoomClosed } from "../features/group/Gone.tsx"
import { ChannelsGate } from "../features/channels/ChannelsGate.tsx"
import { t } from "../i18n.ts"
import { useSession } from "../session/provider.tsx"
import { BackPill, TopBar } from "../features/conversation/topbar.tsx"
import { later } from "./later.tsx"
import { Failed } from "../ui/index.ts"
import { useGroupFailed } from "./loads.ts"
import { NotFoundPane } from "./NotFoundPane.tsx"
import { type AppRoute, back, channelHref, conversationHref, replace, withSide } from "./nav.ts"

// A conversation is what the app opens with; the other pages come when they are asked for, or in a quiet moment.
const ChannelPane = later(() => import("../features/channels/ChannelPane.tsx").then((m) => m.ChannelPane))
const FeedPane = later(() => import("../features/channels/Feed.tsx").then((m) => m.FeedPane))
const PersonPage = later(() => import("../features/profile/PersonPage.tsx").then((m) => m.PersonPage))
const PastStoriesPage = later(() => import("../features/stories/PastStories.tsx").then((m) => m.PastStoriesPage))
const ChannelJoin = later(() => import("../features/join/ChannelJoin.tsx").then((m) => m.ChannelJoin))
const InboxPage = later(() => import("../features/shell/InboxPage.tsx").then((m) => m.InboxPage))
const JoinView = later(() => import("../features/join/JoinView.tsx").then((m) => m.JoinView))
const PersonJoin = later(() => import("../features/join/PersonJoin.tsx").then((m) => m.PersonJoin))
const BotTemplateRoute = later(() => import("../features/new/NewBot.tsx").then((m) => m.BotTemplateRoute))
const DeletedPage = later(() => import("../features/group/DeletedPage.tsx").then((m) => m.DeletedPage))
const GroupPages = later(() => import("../features/group/settings/GroupPages.tsx").then((m) => m.GroupPages))
const PolicyPane = later(() => import("../features/policies/PolicyPages.tsx").then((m) => m.PolicyPane))
const SettingsView = later(() => import("../features/settings/SettingsView.tsx").then((m) => m.SettingsView))
const StickerPackRoute = later(() => import("../features/stickers/PackSheet.tsx").then((m) => m.StickerPackRoute))

export interface Page {
  /** The same page in another address keeps the same key. */
  readonly key: string
  /** `chat`: over the wallpaper, under a top bar of its own that carries Back or the list's button. `card`: on a card;
   *  `pane`: on a card too, and with one pane on the same glass as the lists, for a page of cards. */
  readonly kind: "chat" | "card" | "pane" | "empty"
  readonly node: ReactNode
  /** Who the chat is with, for its top bar while the page itself is still to come. */
  readonly title?: string
}

/** The name in the chat list, for a conversation that hasn't loaded. */
const titleOf = (store: Store, conversationId: string): string => {
  const room = groupOfConversation(store, conversationId)
  if (room && room.view.rooms.length > 1) return room.room.room.name
  const row = store.home.find((r) =>
    r.type === "group" ? r.singleRoomConversationId === conversationId : r.conversation.id === conversationId,
  )
  return row ? homeRowTitle(row) : ""
}

const card = (key: string, node: ReactNode): Page => ({ key, kind: "card", node })
/** One thing to say or to answer: on a piece of glass over the wallpaper; with one pane it is the page. */
const note = (key: string, node: ReactNode): Page => ({
  key,
  kind: "empty",
  node: (
    <div className="flex min-h-0 flex-1 flex-col md:overflow-y-auto md:p-4">
      <div className="note glass flex min-h-0 flex-1 flex-col md:m-auto md:w-full md:max-w-110 md:flex-none md:rounded-sheet">
        {node}
      </div>
    </div>
  ),
})
const pane = (key: string, node: ReactNode): Page => ({ key, kind: "pane", node })

/** The page for `route`; null when its pane is closed (with one pane, a tab is its list alone). */
export const pageOf = (
  route: AppRoute,
  store: Store,
  o: { readonly single: boolean; readonly conversationId: string | null; readonly missing: boolean },
): Page | null => {
  if (o.missing)
    return "groupId" in route
      ? { key: "missing", kind: "chat", node: <GroupGone /> }
      : note("missing", <NotFoundPane />)
  if (o.conversationId !== null)
    return {
      key: `c:${o.conversationId}`,
      kind: "chat",
      title: titleOf(store, o.conversationId),
      node: <ConversationPane conversationId={o.conversationId} />,
    }
  switch (route._tag) {
    case "Contacts":
      return o.single ? null : { key: "contacts", kind: "empty", node: <NobodyPicked /> }
    case "Person":
      return pane(`p:${route.personId}`, <PersonPage id={route.personId} />)
    case "PastStories":
      return pane("stories", <PastStoriesPage />)
    case "Home":
    case "Company":
      return o.single ? null : { key: "empty", kind: "empty", node: <EmptyPane /> }
    case "Group":
      return o.single && store.groups[route.groupId] ? null : { key: "loading", kind: "empty", node: null }
    case "Room": {
      const view = store.groups[route.groupId]
      return view && !view.rooms.some((r) => r.room.id === route.roomId)
        ? { key: `r:${route.roomId}`, kind: "chat", node: <RoomClosed view={view} /> }
        : { key: "loading", kind: "chat", node: <RoomLoading groupId={route.groupId} /> }
    }
    // Still loading.
    case "Conversation":
      return { key: "loading", kind: "chat", node: <Loading /> }
    case "Thread":
      return { key: `t:${route.rootId}`, kind: "chat", node: <ThreadLink rootId={route.rootId} /> }
    case "Feed":
      return o.single ? null : { key: "feed", kind: "chat", node: gated(<FeedPane />) }
    case "Channel":
    case "GroupChannel":
      return {
        key: `ch:${route.channelId}`,
        kind: "chat",
        title: channelById(store, route.channelId)?.name ?? "",
        node: gated(<ChannelPane channelId={route.channelId} />),
      }
    case "ChannelInvite":
      return note(`cj:${route.code}`, gated(<ChannelJoin key={route.code} code={route.code} />))
    case "PersonInvite":
      return note(`u:${route.code}`, <PersonJoin key={route.code} code={route.code} />)
    case "Inbox":
      return { key: "inbox", kind: "chat", title: t("tabs.inbox"), node: <InboxPage /> }
    case "Settings":
    case "Me":
      return o.single ? null : { key: "settings", kind: "pane", node: <SettingsView at={null} /> }
    case "SettingsPage":
      if (route.page === "deleted") return pane("settings", <DeletedPage />)
      return pane("settings", <SettingsView key={[route.page, route.id, route.rule].join("/")} at={route} />)
    case "Policy":
      return pane("policy", <PolicyPane key={route.page} page={route.page} />)
    case "Join":
      return note(`join:${route.code}`, <JoinView key={route.code} code={route.code} />)
    case "GroupSettings":
      return pane(`gs:${route.groupId}`, <GroupPages key={pageKey(route)} route={route} />)
    case "StickerPack":
      return card(`pack:${route.packId}`, <StickerPackRoute packId={route.packId} />)
    case "BotTemplate":
      return card(`bot:${route.templateId}`, <BotTemplateRoute id={route.templateId} />)
    case "NotFound":
      return note("missing", <NotFoundPane />)
  }
}

/** Each page starts at its top; the one before it is gone. */
const pageKey = (r: Extract<AppRoute, { _tag: "GroupSettings" }>) => [r.page, r.id, r.part].join("/")

const gated = (node: ReactNode) => <ChannelsGate>{node}</ChannelsGate>

/** Nothing of the chat is here: what happened, on the glass that a chat's notes stand on, with the way back. */
const ChatFailed = ({ onRetry }: { onRetry: () => void }) => (
  <>
    <TopBar back={<BackPill />} title={null} actions={null} />
    <div className="glass m-auto max-w-full rounded-sheet">
      <Failed title={t("talk.failedTitle")} onRetry={onRetry} />
    </div>
  </>
)

/** A Room whose Group isn't here yet. */
const RoomLoading = ({ groupId }: { groupId: string }) => {
  const { failed, retry } = useGroupFailed(groupId)
  return failed ? <ChatFailed onRetry={retry} /> : <Loading />
}

const Loading = () => (
  <div role="status" className="flex flex-1 items-center justify-center text-sub text-muted">
    {t("common.loading")}
  </div>
)

/** `/t/<root>`: finds the Thread's conversation and opens the Thread over it, so Back leads to the conversation. A post
 *  opens in its Channel, with its comments. */
const ThreadLink = ({ rootId }: { rootId: string }) => {
  const session = useSession()
  const [problem, setProblem] = useState<"gone" | "failed" | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    setProblem(null)
    session.call("threads.list", { rootMessageId: rootId as never, beforeSeq: null, limit: 1 }).then(
      ({ root }) =>
        live &&
        void replace(
          withSide(root.channelId ? channelHref(root.channelId, "feed") : conversationHref(root.conversationId), {
            _tag: "thread",
            rootId,
            pins: false,
          }),
        ),
      (e: { _tag?: string }) => live && setProblem(e._tag === "NotFound" || e._tag === "Forbidden" ? "gone" : "failed"),
    )
    return () => {
      live = false
    }
  }, [session, rootId, tries])
  if (problem === "failed") return <ChatFailed onRetry={() => setTries((n) => n + 1)} />
  return problem === "gone" ? note("missing", <NotFoundPane />).node : <Loading />
}
