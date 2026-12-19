// The Settings tab: sections of rows, each opening a page (the web's settings, same order). No React here.
import { t } from "../../i18n/index.ts"

export type SettingsPage =
  | "profile"
  | "status"
  | "chat"
  | "language"
  | "computers"
  | "bots"
  | "security"
  | "contacts"
  | "blocked"
export type SettingsIcon = "smile" | "chat" | "globe" | "laptop" | "bot" | "shield" | "users" | "contacts"
type Key = Parameters<typeof t>[0]

export interface SettingsRow {
  readonly page: SettingsPage
  /** Looked up at render, in the running language. */
  readonly label: Key
  readonly icon: SettingsIcon
  /** The web's tile color behind the white icon. */
  readonly color: string
}

export const SECTIONS: ReadonlyArray<{ readonly title: Key; readonly rows: ReadonlyArray<SettingsRow> }> = [
  {
    // Profile is the card above the list (web); Status sits here because the phone has no account menu.
    title: "mySettings.you",
    rows: [{ page: "status", label: "me.status", icon: "smile", color: "#eab308" }],
  },
  {
    title: "mySettings.app",
    rows: [
      { page: "chat", label: "home.chat", icon: "chat", color: "#3b82f6" },
      { page: "language", label: "me.language", icon: "globe", color: "#8b5cf6" },
    ],
  },
  {
    title: "mySettings.botsSection",
    rows: [
      { page: "computers", label: "me.computers", icon: "laptop", color: "#f97316" },
      { page: "bots", label: "me.bots", icon: "bot", color: "#14b8a6" },
    ],
  },
  {
    title: "mySettings.account",
    rows: [
      { page: "contacts", label: "contacts.title", icon: "contacts", color: "#f59e0b" },
      { page: "security", label: "privacy.title", icon: "shield", color: "#64748b" },
    ],
  },
]

export const pageHref = (page: SettingsPage) => `/settings/${page}` as const

/** "Signed in 3 Dec 2026, 14:05" style words for a session row; the device or "Unknown device". */
export const sessionWords = (s: { device: string | null; createdAt: number; current: boolean }, date: string) => {
  const signedIn = t("mySettings.signedIn", { time: date })
  return {
    title: s.device ?? t("mySettings.unknownDevice"),
    sub: s.current ? `${t("mySettings.thisDevice")} · ${signedIn}` : signedIn,
  }
}
