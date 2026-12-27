// The first tab and the people tab by server: Chats and Contacts, or a workspace's Home and People. Same routes.
import { isWorkspace, type Store } from "@nawah/client"
import type { IconName } from "@nawah/ui/iconPaths"
import { t } from "../../i18n.ts"

export type Tab = "chats" | "feed" | "contacts" | "settings"

interface TabWords {
  readonly label: string
  readonly icon: IconName
}

export const homeTab = (store: Store): TabWords =>
  isWorkspace(store) ? { label: t("tabs.home"), icon: "home" } : { label: t("tabs.chats"), icon: "chat" }

export const peopleTab = (store: Store): TabWords =>
  isWorkspace(store) ? { label: t("tabs.people"), icon: "users" } : { label: t("contacts.title"), icon: "contacts" }
