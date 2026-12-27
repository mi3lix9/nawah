// The app's URLs. Pure: no router, no store. The path names the conversation or page; the query names what stands
// beside it (`Side`). `/t/:rootId` is a link to a Thread alone: it moves to its conversation's address.

import type { PrivacyKey } from "@nawah/contracts"

export const SETTINGS_PAGES = [
  "profile",
  "status",
  /** Settings › Status › Status rules, and its Places. */
  "status-rules",
  "places",
  "chat",
  /** Settings › Chat folders. */
  "folders",
  /** Settings › Stickers & emoji. */
  "stickers",
  /** Settings › Feed: the Feed tab, where new channels go, mark read on scroll. */
  "feed",
  "language",
  "computers",
  "bots",
  /** Turn off stories, Close friends, Hidden stories, the Archive. */
  "stories",
  /** Privacy and Security: the six privacy rows, read receipts, Blocked people, then password and sessions. */
  "security",
  "contacts",
  "blocked",
  "privacy-lastSeen",
  "privacy-photo",
  "privacy-messages",
  "privacy-groupAdds",
  "privacy-search",
  "privacy-forwards",
  /** The Groups I deleted, for the 30 days they can come back. */
  "deleted",
] as const
export type SettingsPage = (typeof SETTINGS_PAGES)[number]

/** A privacy page's key ("privacy-photo" → "photo"); null for any other page. */
export const privacyKeyOf = (page: SettingsPage | null): PrivacyKey | null =>
  page?.startsWith("privacy-") ? (page.slice("privacy-".length) as PrivacyKey) : null

/** Pages under Privacy and Security: Back goes there, and its row stays current beside them. */
export const underSecurity = (page: SettingsPage | null) => page === "blocked" || privacyKeyOf(page) !== null

/** Group settings' pages, in the order of its list. */
export const GROUP_PAGES = [
  "members",
  "roles",
  "invite",
  "banned",
  "rooms",
  /** What people can do in a Section's Rooms. */
  "sections",
  "messages",
  "bots",
  "summaries",
  "tasks",
  "templates",
  "connections",
  "about",
  "stickers",
  "handover",
] as const
export type GroupPage = (typeof GROUP_PAGES)[number]
/** The pages with one of their own things on a page of its own. */
const WITH_ID: ReadonlyArray<GroupPage> = ["roles", "rooms", "sections", "connections"]
/** A Room's pages under its settings: who can see it, and what people can do there. */
export type ScopePart = "access" | "can"

export type AppRoute =
  | { readonly _tag: "Home" }
  | { readonly _tag: "Conversation"; readonly conversationId: string }
  | { readonly _tag: "Group"; readonly groupId: string }
  | { readonly _tag: "Room"; readonly groupId: string; readonly roomId: string }
  | { readonly _tag: "Thread"; readonly rootId: string }
  /** The Feed tab: the sidebar lists my feeds (All, folders, Saved), the main pane the stream; a phone shows both as one screen. */
  | { readonly _tag: "Feed" }
  /** A channel. `from`: the tab it opened from (Chats or Feed), or the Group it's linked into. */
  | { readonly _tag: "Channel"; readonly channelId: string; readonly from: "chats" | "feed" }
  | { readonly _tag: "GroupChannel"; readonly groupId: string; readonly channelId: string }
  /** Group settings: `page` null is the list of its pages; `id` a role, a Room, a Section or a Connection; `part` a page
   *  of that Room. */
  | {
      readonly _tag: "GroupSettings"
      readonly groupId: string
      readonly page: GroupPage | null
      readonly id: string | null
      readonly part: ScopePart | null
    }
  /** A channel's invite link: its preview with Join. */
  | { readonly _tag: "ChannelInvite"; readonly code: string }
  /** A person's own invite link: opens a Chat with them. */
  | { readonly _tag: "PersonInvite"; readonly code: string }
  /** A sticker pack's link: opens its sheet. */
  | { readonly _tag: "StickerPack"; readonly packId: string }
  /** A Bot template's link: opens its preview. */
  | { readonly _tag: "BotTemplate"; readonly templateId: string }
  /** The Contacts tab: the sidebar lists my contacts (native: its own tab). */
  | { readonly _tag: "Contacts" }
  /** What waits for me: Approvals, mentions, replies. Under the Chats tab. */
  | { readonly _tag: "Inbox" }
  /** Somebody's profile, from the Contacts tab. */
  | { readonly _tag: "Person"; readonly personId: string }
  /** My stories that ended, and those on my profile. */
  | { readonly _tag: "PastStories" }
  | { readonly _tag: "Settings" }
  | { readonly _tag: "SettingsPage"; readonly page: SettingsPage }
  /** The old Me page: shows Settings. */
  | { readonly _tag: "Me" }
  | { readonly _tag: "Join"; readonly code: string }
  | { readonly _tag: "NotFound" }

export const parseRoute = (pathname: string): AppRoute => {
  const p = pathname.split(/[?#]/)[0]!.split("/").filter(Boolean).map(decodeURIComponent)
  const [a, b, c, d] = p
  if (p.length === 0) return { _tag: "Home" }
  if (a === "c" && b && p.length === 2) return { _tag: "Conversation", conversationId: b }
  if (a === "g" && b && p.length === 2) return { _tag: "Group", groupId: b }
  if (a === "g" && b && c === "r" && d && p.length === 4) return { _tag: "Room", groupId: b, roomId: d }
  if (a === "t" && b && p.length === 2) return { _tag: "Thread", rootId: b }
  if (a === "g" && b && c === "ch" && d && p.length === 4) return { _tag: "GroupChannel", groupId: b, channelId: d }
  if (a === "g" && b && c === "settings" && p.length <= 6) return groupSettings(b, p.slice(3))
  if (a === "feed" && p.length === 1) return { _tag: "Feed" }
  if (a === "feed" && b && p.length === 2) return { _tag: "Channel", channelId: b, from: "feed" }
  if (a === "ch" && b && p.length === 2) return { _tag: "Channel", channelId: b, from: "chats" }
  if (a === "cj" && b && p.length === 2) return { _tag: "ChannelInvite", code: b }
  if (a === "u" && b && p.length === 2) return { _tag: "PersonInvite", code: b }
  if (a === "stickers" && b && p.length === 2) return { _tag: "StickerPack", packId: b }
  if (a === "bots" && b === "t" && c && p.length === 3) return { _tag: "BotTemplate", templateId: c }
  if (a === "contacts" && p.length === 1) return { _tag: "Contacts" }
  if (a === "inbox" && p.length === 1) return { _tag: "Inbox" }
  if (a === "contacts" && b && p.length === 2) return { _tag: "Person", personId: b }
  if (a === "stories" && p.length === 1) return { _tag: "PastStories" }
  if (a === "settings" && p.length === 1) return { _tag: "Settings" }
  if (a === "settings" && p.length === 2 && SETTINGS_PAGES.includes(b as SettingsPage))
    return { _tag: "SettingsPage", page: b as SettingsPage }
  if (a === "me" && p.length === 1) return { _tag: "Me" }
  if (a === "join" && b && p.length === 2) return { _tag: "Join", code: b }
  return { _tag: "NotFound" }
}

/** The pages of a Channel's side pane: `about` (an admin's settings) is the first, the rest open from it. */
export const CHANNEL_PAGES = ["about", "edit", "topics", "subscribers", "invite", "groups"] as const
export type ChannelPage = (typeof CHANNEL_PAGES)[number]
const groupSettings = (groupId: string, [page, id, part]: ReadonlyArray<string>): AppRoute => {
  const known = GROUP_PAGES.find((x) => x === page)
  if (page === undefined) return { _tag: "GroupSettings", groupId, page: null, id: null, part: null }
  const ok =
    known !== undefined &&
    (id === undefined ? known !== "sections" : WITH_ID.includes(known)) &&
    (part === undefined || (known === "rooms" && (part === "access" || part === "can")))
  if (!ok) return { _tag: "NotFound" }
  return { _tag: "GroupSettings", groupId, page: known, id: id ?? null, part: (part as ScopePart | undefined) ?? null }
}

/** What the side pane shows. Part of the address, so Back closes it and a link opens it. */
export type Side =
  /** `pins`: that Thread's pinned messages, inside it. */
  | { readonly _tag: "thread"; readonly rootId: string; readonly pins: boolean }
  | { readonly _tag: "threads" }
  | { readonly _tag: "pins" }
  | { readonly _tag: "members" }
  /** The chat's photos, files, links and voice messages. */
  | { readonly _tag: "media" }
  /** A Channel's own page: `?side=channel`, `?side=channel-topics`. */
  | { readonly _tag: "channel"; readonly page: ChannelPage }

export const sideOf = (query: { readonly thread?: unknown; readonly side?: unknown }): Side | null => {
  const { thread, side } = query
  if (typeof thread === "string" && thread !== "") return { _tag: "thread", rootId: thread, pins: side === "pins" }
  if (side === "channel") return { _tag: "channel", page: "about" }
  const page = CHANNEL_PAGES.find((x) => x !== "about" && side === `channel-${x}`)
  if (page) return { _tag: "channel", page }
  return side === "threads" || side === "pins" || side === "members" || side === "media" ? { _tag: side } : null
}

/** `path` with this side pane open. */
export const withSide = (path: string, side: Side | null) =>
  side === null
    ? path
    : side._tag === "thread"
      ? `${path}?thread=${seg(side.rootId)}${side.pins ? "&side=pins" : ""}`
      : side._tag === "channel" && side.page !== "about"
        ? `${path}?side=channel-${side.page}`
        : `${path}?side=${side._tag}`

const seg = encodeURIComponent
export const homeHref = "/"
export const conversationHref = (conversationId: string) => `/c/${seg(conversationId)}`
export const groupHref = (groupId: string) => `/g/${seg(groupId)}`
export const roomHref = (groupId: string, roomId: string) => `/g/${seg(groupId)}/r/${seg(roomId)}`
export const groupSettingsHref = (groupId: string, page?: GroupPage, id?: string, part?: ScopePart) =>
  [`/g/${seg(groupId)}/settings`, page, id === undefined ? undefined : seg(id), part].filter(Boolean).join("/")
export const threadHref = (rootId: string) => `/t/${seg(rootId)}`
export const settingsHref = (page?: SettingsPage) => (page ? `/settings/${page}` : "/settings")
export const contactsHref = "/contacts"
export const inboxHref = "/inbox"
export const personHref = (personId: string) => `/contacts/${seg(personId)}`
export const pastStoriesHref = "/stories"
export const feedHref = "/feed"
/** A channel, opened from Chats (`/ch/…`) or the Feed (`/feed/…`). */
export const channelHref = (channelId: string, from: "chats" | "feed" = "chats") =>
  from === "feed" ? `/feed/${seg(channelId)}` : `/ch/${seg(channelId)}`
export const groupChannelHref = (groupId: string, channelId: string) => `/g/${seg(groupId)}/ch/${seg(channelId)}`
export const channelInviteHref = (code: string) => `/cj/${seg(code)}`
export const stickerPackHref = (packId: string) => `/stickers/${seg(packId)}`
export const joinHref = (code: string) => `/join/${seg(code)}`

/** Settings, Settings › a page, or the old /me; null elsewhere. `page` is null on the bare list. */
export const settingsRoute = (route: AppRoute): { page: SettingsPage | null } | null =>
  route._tag === "SettingsPage"
    ? { page: route.page }
    : route._tag === "Settings" || route._tag === "Me"
      ? { page: null }
      : null
