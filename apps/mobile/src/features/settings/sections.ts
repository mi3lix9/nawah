// The Settings tab: sections of rows, each opening a page (the web's settings, same order). No React here.
import { t } from "../../i18n/index.ts"

export type SettingsPage = "profile" | "status" | "chat" | "language" | "computers" | "bots" | "security"
export type SettingsIcon = "person" | "smile" | "palette" | "globe" | "laptop" | "bot" | "lock"
type Key = Parameters<typeof t>[0]

export interface SettingsRow {
  readonly page: SettingsPage
  /** Looked up at render, in the running language. */
  readonly label: Key
  readonly icon: SettingsIcon
}

export const SECTIONS: ReadonlyArray<{ readonly title: Key; readonly rows: ReadonlyArray<SettingsRow> }> = [
  {
    title: "mySettings.you",
    rows: [
      { page: "profile", label: "mySettings.profile", icon: "person" },
      { page: "status", label: "me.status", icon: "smile" },
    ],
  },
  {
    title: "mySettings.app",
    rows: [
      { page: "chat", label: "home.chat", icon: "palette" },
      { page: "language", label: "me.language", icon: "globe" },
    ],
  },
  {
    title: "mySettings.botsSection",
    rows: [
      { page: "computers", label: "me.computers", icon: "laptop" },
      { page: "bots", label: "me.bots", icon: "bot" },
    ],
  },
  { title: "mySettings.account", rows: [{ page: "security", label: "mySettings.security", icon: "lock" }] },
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
