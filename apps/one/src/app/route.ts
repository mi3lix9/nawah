// The app's URLs. Pure: no router, no store. The path names the conversation or page; the query names what stands
// beside it (`Side`). `/t/:rootId` is a link to a Thread alone: it moves to its conversation's address.

import { POLICY_PAGES, type PolicyPage, type PrivacyKey } from "@nawah/contracts"

export const SETTINGS_PAGES = [
  "profile",
  /** Opens Set a status. */
  "status",
  /** My rule sets; `/settings/status-rules/<set>` and `…/<set>/<rule>` are one of them ("new": not saved yet). */
  "status-rules",
  /** Where rules know I am; `/settings/places/<place>` is one of them. */
  "places",
  "notifications",
  "theme",
  "language",
  "folders",
  "stickers",
  "stories",
  "feed",
  "privacy",
  "blocked",
  /** Which Bots may send what I write to an AI company. */
  "ai",
  "devices",
  /** Decisions about me, and appealing them. */
  "decisions",
  /** My password, my devices, and deleting my account. */
  "account",
  /** `/delete-account` too, which app stores link to; `/settings/delete-account/<id>`: a new owner for that Group or Channel. */
  "delete-account",
  "bots",
  "server",
  /** A workspace's Groups besides its main one, for its admins. */
  "company-groups",
  /** What the server's owner set, read only. */
  "server-settings",
  /** The words and links the owner doesn't want in public places. */
  "server-words",
  /** What people reported, for the owner and trusted people; `/settings/reports/<id>` is one of them. */
  "reports",
  "about",
  "keys",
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

/** Pages that moved: their old addresses still open them. */
const MOVED: Readonly<Record<string, SettingsPage>> = { chat: "theme", security: "privacy", computers: "bots" }

/** One Settings page. `id`: which rule set or place; `rule`: which rule of the set. */
export interface SettingsAt {
  readonly page: SettingsPage
  readonly id?: string
  readonly rule?: string
}

/** A privacy page's key ("privacy-photo" → "photo"); null for any other page. */
export const privacyKeyOf = (page: SettingsPage | null): PrivacyKey | null =>
  page?.startsWith("privacy-") ? (page.slice("privacy-".length) as PrivacyKey) : null

/** The page of the Settings list that `page` is under; `page` itself when it has a row of its own. */
export const settingsRow = (page: SettingsPage): SettingsPage =>
  privacyKeyOf(page) !== null
    ? "privacy"
    : page === "places"
      ? "status-rules"
      : page === "delete-account"
        ? "account"
        : page === "server-settings" || page === "server-words" || page === "reports"
          ? "server"
          : page === "keys"
            ? "about"
            : page

/** Where Back leads from a Settings page. */
export const settingsAbove = ({ page, id, rule }: SettingsAt): string =>
  rule !== undefined && id !== undefined
    ? ruleSetHref(id)
    : id !== undefined
      ? settingsHref(page)
      : page === "blocked" || page === "ai"
        ? settingsHref("privacy")
        : page === "server-words"
          ? settingsHref("server-settings")
          : settingsRow(page) === page
            ? settingsHref()
            : settingsHref(settingsRow(page))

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
  /** Messages here that somebody reported, for whoever may delete messages. */
  "reports",
] as const
export type GroupPage = (typeof GROUP_PAGES)[number]
/** The pages with one of their own things on a page of its own. */
const WITH_ID: ReadonlyArray<GroupPage> = ["roles", "rooms", "sections", "connections"]
/** A Room's pages under its settings: who can see it, and what people can do there. */
export type ScopePart = "access" | "can"

export type AppRoute =
  | { readonly _tag: "Home" }
  /** The company tab of a workspace: its main Group's Rooms. */
  | { readonly _tag: "Company" }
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
  | ({ readonly _tag: "SettingsPage" } & SettingsAt)
  /** The old Me page: shows Settings. */
  | { readonly _tag: "Me" }
  | { readonly _tag: "Join"; readonly code: string }
  /** The server's policies, for anyone: `/privacy`, `/terms`… */
  | { readonly _tag: "Policy"; readonly page: PolicyPage }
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
  if (a === "company" && p.length === 1) return { _tag: "Company" }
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
  if (a === "settings" && b === "contacts" && p.length === 2) return { _tag: "Contacts" }
  if (a === "settings" && b) {
    const page = MOVED[b] ?? SETTINGS_PAGES.find((x) => x === b)
    const deep =
      page === "status-rules" ? 4 : page === "places" || page === "delete-account" || page === "reports" ? 3 : 2
    if (page && p.length <= deep)
      return { _tag: "SettingsPage", page, ...(c ? { id: c } : {}), ...(d ? { rule: d } : {}) }
  }
  if (a === "delete-account" && p.length === 1) return { _tag: "SettingsPage", page: "delete-account" }
  if (a === "me" && p.length === 1) return { _tag: "Me" }
  if (a === "join" && b && p.length === 2) return { _tag: "Join", code: b }
  const policy = p.length === 1 ? POLICY_PAGES.find((x) => x === a) : undefined
  if (policy) return { _tag: "Policy", page: policy }
  return { _tag: "NotFound" }
}

/** The pages of a Channel's side pane: `about` (an admin's settings) is the first, the rest open from it. */
export const CHANNEL_PAGES = ["about", "edit", "topics", "subscribers", "invite", "groups", "handover"] as const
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
  /** The details of the open chat: a Room and who is in it, or a person. */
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
export const companyHref = "/company"
export const conversationHref = (conversationId: string) => `/c/${seg(conversationId)}`
export const groupHref = (groupId: string) => `/g/${seg(groupId)}`
export const roomHref = (groupId: string, roomId: string) => `/g/${seg(groupId)}/r/${seg(roomId)}`
export const groupSettingsHref = (groupId: string, page?: GroupPage, id?: string, part?: ScopePart) =>
  [`/g/${seg(groupId)}/settings`, page, id === undefined ? undefined : seg(id), part].filter(Boolean).join("/")
export const threadHref = (rootId: string) => `/t/${seg(rootId)}`
export const settingsHref = (page?: SettingsPage) => (page ? `/settings/${page}` : "/settings")
/** A rule set; `NEW`: the one being made. */
export const ruleSetHref = (id: string) => `/settings/status-rules/${seg(id)}`
export const ruleHref = (setId: string, ruleId: string) => `${ruleSetHref(setId)}/${seg(ruleId)}`
/** Settings › Account › Delete my account, by the address that works signed out too. */
export const deleteAccountHref = "/delete-account"
/** Where a Group or Channel gets a new owner before I delete my account. */
export const newOwnerHref = (id: string) => `/settings/delete-account/${seg(id)}`
/** One report. */
export const reportHref = (id: string) => `/settings/reports/${seg(id)}`
export const placeHref = (id: string) => `/settings/places/${seg(id)}`
/** In place of an id: it isn't saved yet. */
export const NEW = "new"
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
export const policyHref = (page: PolicyPage) => `/${page}`
export const joinHref = (code: string) => `/join/${seg(code)}`

/** Settings, Settings › a page, or the old /me; null elsewhere. `page` is null on the bare list. */
export const settingsRoute = (route: AppRoute): { page: SettingsPage | null } | null =>
  route._tag === "SettingsPage"
    ? { page: route.page }
    : route._tag === "Settings" || route._tag === "Me"
      ? { page: null }
      : null
