// The Settings tab: sections of rows, each opening a page (the web's settings, same order). No React here.

export type SettingsPage = "profile" | "status" | "chat" | "language" | "computers" | "bots" | "security"
export type SettingsIcon = "person" | "smile" | "palette" | "globe" | "laptop" | "bot" | "lock"

export interface SettingsRow {
  readonly page: SettingsPage
  readonly label: string
  readonly icon: SettingsIcon
}

export const SECTIONS: ReadonlyArray<{ readonly title: string; readonly rows: ReadonlyArray<SettingsRow> }> = [
  {
    title: "You",
    rows: [
      { page: "profile", label: "Profile", icon: "person" },
      { page: "status", label: "Status", icon: "smile" },
    ],
  },
  {
    title: "App",
    rows: [
      { page: "chat", label: "Chat", icon: "palette" },
      { page: "language", label: "Language", icon: "globe" },
    ],
  },
  {
    title: "Bots",
    rows: [
      { page: "computers", label: "My computers", icon: "laptop" },
      { page: "bots", label: "My Bots", icon: "bot" },
    ],
  },
  { title: "Account", rows: [{ page: "security", label: "Security", icon: "lock" }] },
]

export const pageHref = (page: SettingsPage) => `/settings/${page}` as const

/** "Signed in 3 Dec 2026, 14:05" style words for a session row; the device or "Unknown device". */
export const sessionWords = (s: { device: string | null; createdAt: number; current: boolean }, date: string) => ({
  title: s.device ?? "Unknown device",
  sub: `${s.current ? "This device · " : ""}Signed in ${date}`,
})
