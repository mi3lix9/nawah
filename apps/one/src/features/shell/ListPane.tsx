// The list pane: the open tab's list over the tabs. The chat list stays mounted under the other tabs, so its search,
// filter, Folder and place are there when I come back.
import { isWorkspace } from "@nawah/client"
import { useLayout } from "../../app/layout.ts"
import { STRIP } from "../../app/panes.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn } from "../../ui/index.ts"
import { FeedList } from "../channels/Feed.tsx"
import { SettingsNav } from "../settings/SettingsNav.tsx"
import { ContactsList } from "../contacts/ContactsList.tsx"
import { HomeList } from "./HomeList.tsx"
import { PeopleList } from "./PeopleList.tsx"
import { TabBar } from "./TabBar.tsx"
import type { Tab } from "./tabs.ts"
import { WorkspaceList } from "./WorkspaceList.tsx"

export const ListPane = ({
  tab,
  strip,
  closed,
  width,
}: {
  tab: Tab
  /** Only the photos. */
  strip: boolean
  /** The strip is all there is; else an open Group's Rooms stand over the rest of this card. */
  closed: boolean
  width: number
}) => {
  const short = useLayout().size === "short"
  const workspace = isWorkspace(useSessionState().store)
  return (
    <>
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col overflow-hidden",
          strip && !closed && "border-e border-glass-border",
        )}
        style={strip ? { width: STRIP } : {}}
      >
        {/* Under another tab it is clear too: Android draws the fields and icons of what is only invisible. */}
        {/* The strip clips the list, laid out at its full width: nothing reflows, so its scroll stays. */}
        <div
          className={cn("flex min-h-0 flex-1 flex-col", tab !== "chats" && "invisible absolute inset-0 opacity-0")}
          inert={tab !== "chats"}
          data-rail={strip ? "" : undefined}
          style={strip ? { width } : {}}
        >
          {workspace ? <WorkspaceList rail={strip} /> : <HomeList rail={strip} />}
        </div>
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
        ) : null}
      </div>
      {/* On a phone on its side the photos need the height: the tabs come back with the list. */}
      {closed && short ? null : <TabBar tab={tab} stacked={closed} />}
    </>
  )
}
