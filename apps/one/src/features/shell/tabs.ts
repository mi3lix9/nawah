// The tabs by server: Chats and Contacts, or a workspace's company, Chats and People.
import { homeGroup, homeGroupId, isWorkspace, type Store } from "@nawah/client"
import type { Group } from "@nawah/contracts"
import type { IconName } from "@nawah/ui/iconPaths"
import { t } from "../../i18n.ts"
import type { Tab } from "./tabNames.ts"

export type { Tab } from "./tabNames.ts"

interface TabWords {
  readonly label: string
  readonly icon: IconName
}

/** The workspace's main Group, from the chat list until it is loaded itself. */
export const companyGroup = (store: Store): Group | null => {
  const id = homeGroupId(store)
  const row = store.home.find((r) => r.type === "group" && r.group.id === id)
  return homeGroup(store)?.group ?? (row?.type === "group" ? row.group : null)
}

export const companyTab = (store: Store): TabWords => ({
  label: companyGroup(store)?.name ?? store.server.name ?? t("tabs.company"),
  icon: "home",
})

export const chatsTab = (): TabWords => ({ label: t("tabs.chats"), icon: "chat" })

export const peopleTab = (store: Store): TabWords =>
  isWorkspace(store) ? { label: t("tabs.people"), icon: "users" } : { label: t("contacts.title"), icon: "contacts" }

/** What the list pane is called while that tab is open. */
export const tabLabel = (tab: Tab, store: Store) =>
  tab === "company"
    ? companyTab(store).label
    : tab === "contacts"
      ? peopleTab(store).label
      : tab === "settings"
        ? t("tabs.settings")
        : tab === "feed"
          ? t("feed.title")
          : chatsTab().label
