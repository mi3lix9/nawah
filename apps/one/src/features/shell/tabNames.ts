// The tabs by name, and what this device keeps about them. Pure.
export const TABS = ["company", "chats", "feed", "contacts", "settings"] as const
export type Tab = (typeof TABS)[number]

export const tabNamed = (name: unknown): Tab | null => TABS.find((x) => x === name) ?? null

/** What `ui.listTab` was saved as. */
export const parseListTab = (saved: string | null): { readonly path: string; readonly tab: Tab } | null => {
  try {
    const [path, name] = JSON.parse(saved ?? "[]") as ReadonlyArray<unknown>
    const tab = tabNamed(name)
    return typeof path === "string" && tab !== null ? { path, tab } : null
  } catch {
    return null
  }
}
