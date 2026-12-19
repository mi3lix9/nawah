// Group sheets that open full screen on a phone (owner: "make full screen on mobile"), a form sheet when wider.
export const FULL_ON_PHONE = ["settings", "invite", "add-room", "add-bot", "permissions"] as const

/** Whether the screen at `path` is one of them. */
export const isFullOnPhone = (path: string) =>
  FULL_ON_PHONE.some((sheet) => new RegExp(`^/g/[^/]+/${sheet}$`).test(path))
