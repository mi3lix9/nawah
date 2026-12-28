// The list pane: the open tab's list over the tabs. The chat list stays mounted under the other tabs, so its search,
// filter, Folder and place are there when I come back.
import { isWorkspace } from "@nawah/client"
import { useSafeAreaInsets } from "one"
import { useLayout, useMobile } from "../../app/layout.ts"
import { STRIP } from "../../app/panes.ts"
import { useUi } from "../../app/ui.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn } from "../../ui/index.ts"
import { ContactsList } from "../contacts/ContactsList.tsx"
import { HomeList } from "./HomeList.tsx"
import { PeopleList } from "./PeopleList.tsx"
import { outOfReach, OWN_VIEW } from "../../ui/outOfReach.ts"
import { TabBar } from "./TabBar" // no extension: the platform file wins
import type { Tab } from "./tabs.ts"
import { later } from "../../app/later.tsx"

const FeedList = later(() => import("../channels/Feed.tsx").then((m) => m.FeedList))
const GroupNav = later(() => import("../group/settings/GroupNav.tsx").then((m) => m.GroupNav))
const SettingsNav = later(() => import("../settings/SettingsNav.tsx").then((m) => m.SettingsNav))

export const ListPane = ({
  tab,
  strip,
  closed,
  width,
  settingsOf,
}: {
  tab: Tab
  /** Only the photos. */
  strip: boolean
  /** The strip is all there is; else an open Group's Rooms stand over the rest of this card. */
  closed: boolean
  width: number
  /** The Group whose settings stand here, beside one of their pages. */
  settingsOf: string | null
}) => {
  const chats = tab === "chats" && settingsOf === null
  const short = useLayout().size === "short"
  const workspace = isWorkspace(useSessionState().store)
  const rail = strip ? (closed ? "closed" : "rooms") : null
  const picking = useUi((u) => u.picking !== null)
  // The system's bar on an iPhone lies over the list; its last row comes clear of it.
  const { bottom } = useSafeAreaInsets()
  const under = process.env.ONE_PLATFORM === "ios" && useMobile() && !(picking && tab === "chats") ? 49 + bottom : 0
  return (
    <>
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col overflow-hidden",
          strip && !closed && "border-e border-glass-border",
        )}
        style={{ ...(strip ? { width: STRIP } : {}), ...(under ? { ["--under-tabs" as string]: `${under}px` } : {}) }}
      >
        {/* Under another tab it is clear too: Android draws the fields and icons of what is only invisible. */}
        {/* The strip clips the list, laid out at its full width: nothing reflows, so its scroll stays. */}
        <div
          className={cn("flex min-h-0 flex-1 flex-col", OWN_VIEW, !chats && "invisible absolute inset-0 opacity-0")}
          {...outOfReach(!chats)}
          data-rail={strip ? "" : undefined}
          style={strip ? { width } : {}}
        >
          <HomeList rail={rail} />
        </div>
        {settingsOf !== null ? (
          <GroupNav key={settingsOf} groupId={settingsOf} />
        ) : tab === "settings" ? (
          <SettingsNav />
        ) : tab === "contacts" ? (
          workspace ? (
            <PeopleList />
          ) : (
            <ContactsList />
          )
        ) : tab === "feed" ? (
          <FeedList />
        ) : null}
      </div>
      {/* On a phone on its side the photos need the height: the tabs come back with the list. */}
      {(closed && short) || (picking && tab === "chats" && !strip) ? null : <TabBar tab={tab} stacked={closed} />}
    </>
  )
}
