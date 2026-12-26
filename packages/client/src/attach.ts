// What can be added to a message; a Room's permissions take some away (`allowedAttachTabs`).
export const ATTACH_TABS = ["gallery", "file", "location", "poll", "todo", "contact", "audio"] as const
export type AttachTab = (typeof ATTACH_TABS)[number]
