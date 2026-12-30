// Cross-pane UI state that apps/web keeps in `Model.ui` (apps/web/src/app/model.ts). State one screen owns stays in
// that screen's useState; only what several panes read lives here. Feature agents add fields as they port.
import { parseRecent, type StickerPicks } from "@nawah/client"
import { type NawahTheme, parseTheme, SERVER_THEME, startTheme, type ThemeMode } from "@nawah/ui/theme"
import { Option } from "effect"
import type { LinkChoice, MessageSticker, NewContent, Sticker } from "@nawah/contracts"
import { parseListTab, type Tab, tabNamed } from "../features/shell/tabNames.ts"
import type { StickerSource } from "../features/stickers/source.ts"
import type { Picked } from "../features/conversation/attach/picked.ts"
import { useSyncExternalStore } from "react"
import { onForgetAccount, onForgetPerson } from "../session/account.ts"
import { savedServer } from "../session/backend.ts"
import { knownInfo } from "../session/serverInfo.ts"
import { readPref, writePref } from "../session/storage.ts"

/** A room's or Section's settings tab: its form, or its Permissions (overwrites). */

/** A section of Bot settings, in its side list. */
export type BotSection =
  | "general"
  | "instructions"
  | "memory"
  | "tasks"
  | "team"
  | "connections"
  | "activity"
  | "people"
  | "permissions"
  | "groups"

/** Inside Automatic tasks: "New task"'s starting points, or a task's editor (`id` null: a new one, from `preset`). */
export type BotTaskView =
  | { readonly _tag: "pick" }
  | { readonly _tag: "edit"; readonly id: string }
  | { readonly _tag: "edit"; readonly id: null; readonly preset: import("@nawah/client").TaskPreset }

/** A page of New Bot. `read`: one text of the template in full. */
export type NewBotPage =
  | { readonly _tag: "job" }
  | { readonly _tag: "kind" }
  | { readonly _tag: "name" }
  | { readonly _tag: "make" }
  /** Connect a computer. */
  | { readonly _tag: "connect" }
  | { readonly _tag: "gallery" }
  /** Paste a GitHub link, or open a file. */
  | { readonly _tag: "link" }
  | { readonly _tag: "preview"; readonly ref: import("@nawah/contracts").TemplateRef }
  | {
      readonly _tag: "read"
      readonly ref: import("@nawah/contracts").TemplateRef
      readonly place: import("@nawah/client").TemplatePlace
    }

/** A page of "Share as a template", over its first one. */
export type SharePage =
  | { readonly _tag: "read"; readonly place: import("@nawah/client").TemplatePlace }
  /** Pick a chat to put the link in. */
  | { readonly _tag: "chat" }

/** A rule set being made (a ready one's copy, or blank), not saved yet: `rank` places it in my list when it is. */
export interface NewRuleSet {
  readonly draft: import("@nawah/contracts").StatusRuleGroupDraft
  readonly rank: import("@nawah/client").PresetRank
}

/** The open sheet or dialog: what it is about. Its form fields are the sheet's own state. */
export type Sheet =
  /** Adding people to a Group. `first`: straight to its invite link, or to adding a Bot. */
  | { readonly _tag: "AddMembers"; readonly groupId: string; readonly first?: "link" | "bots" }
  | { readonly _tag: "AddRoom"; readonly groupId: string }
  | { readonly _tag: "NewGroup" }
  /** My own settings for a Group's summaries. */
  | { readonly _tag: "MySummaries"; readonly groupId: string }
  /** `tab` left out: General, or on a phone the list of sections. `task` only with tab "tasks", `move` (its move to
   *  another computer or folder) with "general", `groupId` (its settings in one Group) and there `memory` with "groups". */
  | {
      readonly _tag: "BotSettings"
      readonly botId: string
      readonly tab?: BotSection
      readonly task?: BotTaskView
      readonly move?: true
      readonly groupId?: string
      readonly memory?: true
    }
  /** New Bot and the gallery of Bot templates, one window. `pages`: the open one is last, and Back takes it off.
   *  `homeGroupId`: a Bot for that Group. */
  | {
      readonly _tag: "NewBot"
      readonly pages: readonly [NewBotPage, ...ReadonlyArray<NewBotPage>]
      readonly homeGroupId?: string
    }
  | { readonly _tag: "ShareBotTemplate"; readonly botId: string; readonly page?: SharePage }
  /** What a newer version of a Bot's template changes, and which parts to take. */
  | { readonly _tag: "TemplateUpdate"; readonly botId: string }
  /** Proactive Bots: a task's editor (`automationId` null: new). With `groupId` it is a sheet of its own and Back goes
   *  to that Group's tasks; without, it opens inside Bot settings. */
  | {
      readonly _tag: "EditAutomation"
      readonly botId: string
      readonly automationId: string | null
      readonly groupId?: string
    }
  | { readonly _tag: "Status" }
  /** My account: status, Do not disturb, notifications and theme, from any screen (features/settings/AccountSheet.tsx). */
  | {
      readonly _tag: "Account"
      /** What was pressed: with room for it, the sheet stands beside it. */
      readonly opener?: unknown
    }
  /** A photo, full size; `key` is its `photoKey`, null without a photo: then its initials on `color`. */
  | { readonly _tag: "PhotoView"; readonly key: string | null; readonly name: string; readonly color?: string }
  | { readonly _tag: "ChangePassword" }
  | { readonly _tag: "SignOut" }
  /** My personal invite link (features/settings/InviteSheet.tsx). */
  | { readonly _tag: "MyInvite" }
  | { readonly _tag: "DeleteThread"; readonly rootId: string }
  /** Report something (features/reports). `person`: whom to offer to block after it. */
  | {
      readonly _tag: "Report"
      readonly target: import("@nawah/contracts").ReportTarget
      readonly name: string
      readonly person: { readonly id: string; readonly name: string } | null
    }
  /** What was decided about somebody, and suspending or banning them, for whoever answers reports. */
  | { readonly _tag: "PersonSafety"; readonly id: string; readonly name: string }
  /** A forum room's New post. */
  | { readonly _tag: "NewPost"; readonly conversationId: string; readonly groupId: string; readonly roomId: string }
  /** A forum Post's tags. */
  | { readonly _tag: "PostTags"; readonly rootId: string }
  /** A person's or Bot's profile. */
  | { readonly _tag: "Profile"; readonly id: string }
  /** A Bot's HTML page (a "bot-html" message), full screen. */
  | { readonly _tag: "HtmlPage"; readonly messageId: string; readonly title: string }
  | { readonly _tag: "DeleteMessages"; readonly ids: ReadonlyArray<string> }
  /** The photos or files of an album I sent, to take one out. */
  | { readonly _tag: "AlbumItems"; readonly messageId: string }
  /** Say no to somebody who asks to chat. */
  | { readonly _tag: "DeleteRequest"; readonly conversationId: string; readonly name: string }
  /** Who read my message, and whom it only reached. */
  | { readonly _tag: "ReadBy"; readonly messageId: string }
  /** "Pin this message?" with its one checkbox by chat type. */
  | { readonly _tag: "PinMessage"; readonly messageId: string }
  /** "Unpin all", asked once, for a flow (a thread's when `threadRootId` is set). */
  | { readonly _tag: "UnpinAll"; readonly conversationId: string; readonly threadRootId: string | null }
  /** Pick a Chat or Room to forward `ids` to (oldest first). */
  | { readonly _tag: "Forward"; readonly ids: ReadonlyArray<string> }
  /** Add to contacts, or Edit contact: my name for them. */
  | { readonly _tag: "EditContact"; readonly personId: string }
  /** Block (or unblock) someone, after a confirm. */
  | { readonly _tag: "ConfirmBlock"; readonly personId: string; readonly name: string; readonly block: boolean }
  /** A person picker: a privacy rule's "Always allow" / "Never allow" (`key`), Blocked people, or a new Contact. */
  /** New folder (`folderId` null, from `preset` when given) or Edit folder; `pick` opens on its chat picker. */
  | {
      readonly _tag: "EditFolder"
      readonly folderId: string | null
      readonly preset?: import("@nawah/contracts").FolderDraft
      readonly pick?: "include" | "exclude"
    }
  /** Channels: make one, find one, mine, "Show it in" (also as I join, by id or by `code`), the Topics I follow, linking one
   *  into a Group (from the Group, or from the Channel). */
  | { readonly _tag: "NewChannel" }
  | { readonly _tag: "FindChannel" }
  | { readonly _tag: "ManageChannels" }
  | {
      readonly _tag: "ShowIn"
      readonly channelId: string
      readonly join: boolean
      readonly code?: string | null
    }
  | { readonly _tag: "FollowTopics"; readonly channelId: string }
  | { readonly _tag: "LinkChannel"; readonly groupId: string }
  | { readonly _tag: "ShowInGroup"; readonly channelId: string }
  | { readonly _tag: "SearchChannel"; readonly channelId: string }
  /** A post: its Topic (`messageId` null: of the one being written), its text, deleting it, any emoji for it. */
  | { readonly _tag: "PostTopic"; readonly messageId: string | null; readonly channelId: string }
  | { readonly _tag: "EditPost"; readonly message: import("@nawah/contracts").Message }
  | { readonly _tag: "DeletePost"; readonly messageId: string }
  | { readonly _tag: "PostEmoji"; readonly messageId: string }
  /** Find people, to write to or to add to my Contacts. */
  | { readonly _tag: "AddPerson"; readonly query?: string }
  /** How much a chat tells me. */
  | { readonly _tag: "ChatLevel"; readonly chat: import("@nawah/contracts").ChatRef; readonly name: string }
  /** My story: add one, look at what shows now, my past ones. `groupId`: one for that Group. */
  | { readonly _tag: "MyStory"; readonly groupId?: string }
  /** A pack, from a tapped sticker or a pack link (`sticker` null). Only the sticker shows when the pack is private. */
  | { readonly _tag: "StickerPack"; readonly packId: string; readonly sticker: Sticker | null }
  /** Making a sticker from one of `sources`, or editing `sticker`. `packId` null asks for the pack at the end.
   *  `groupId`: opened from that Group's settings, where Back returns. */
  | {
      readonly _tag: "StickerEditor"
      readonly sources: ReadonlyArray<StickerSource>
      readonly sticker: Sticker | null
      readonly packId: string | null
      readonly groupId: string | null
    }
  /** A pack I can edit; `groupId` when it is a Group's. */
  | { readonly _tag: "EditStickerPack"; readonly packId: string; readonly groupId: string | null }
  | { readonly _tag: "NewStickerPack"; readonly groupId: string | null }
  | { readonly _tag: "SavedStickers" }
  | {
      readonly _tag: "PickPeople"
      readonly target: "allow" | "deny" | "block" | "contact" | "trust"
      readonly key: import("@nawah/contracts").PrivacyKey | null
    }

export interface Ui {
  readonly sheet: Sheet | null
  /** The question before a Bot gets what I write there (features/consent). Over `sheet`, which keeps what I wrote or chose. */
  readonly consent: { readonly conversationId: string; readonly ask: import("@nawah/client").ConsentAsk } | null
  /** The rule set being made, until it is turned on. */
  readonly newRules: NewRuleSet | null
  /** The conversation or Group id in the route that the server says doesn't exist for me (shows Not found). */
  readonly missing: string | null
  /** The Group in the address that didn't load, while nothing of it is here; and how often it was asked for again. */
  readonly groupFailed: string | null
  readonly groupTries: number
  /** The New dialog (Chat or Group; its Bot tab opens the sheet `NewBot`). */
  readonly newOpen: boolean
  /** Composer drafts by key: a conversation id, or `t:<rootId>` for a thread. */
  readonly drafts: Readonly<Record<string, string>>
  /** What the `:name:`s of each draft stand for, when picked: they win over my library's names. */
  readonly stickerPicks: Readonly<Record<string, StickerPicks>>
  /** Ids of the stickers used last, newest first. Kept on this device. */
  readonly recentStickers: ReadonlyArray<string>
  /** Typing an emoji offers the stickers tagged with it. Kept on this device; on by default. */
  readonly suggestStickers: boolean
  /** The panel's tab, as I left it on this device. */
  readonly panelTab: "emoji" | "stickers"
  /** The open Thread's root message. The address says it (`?thread=`, ./nav.ts) and the shell keeps it here for whoever
   *  reads one slice; in a threads-mode Bot chat, whose open Thread is the page itself, it lives only here. */
  readonly threadRootId: string | null
  /** Select messages: the pane, `where` it runs (conversation or thread root) and what's picked (nothing yet: `[]`), in pick
   *  order. */
  readonly selecting: {
    readonly pane: "main" | "thread"
    readonly where: string
    readonly ids: ReadonlyArray<string>
  } | null
  /** Persisted per device (`nawah.<key>` in localStorage). The list's width in a large window (./layout.ts). */
  readonly listWidth: number
  /** The side pane's width beside a conversation; null until I set it. */
  readonly sideWidth: number | null
  /** The chat list beside a conversation: open, or closed to its strip of photos with the button in the conversation's top bar. */
  readonly listOpen: boolean
  /** Members stay open beside a Room when there is room for them. */
  readonly membersOpen: boolean
  readonly recentEmoji: ReadonlyArray<string>
  readonly theme: ThemeMode
  /** The server's own theme (`startTheme`) is kept as no choice, so it follows the owner's accent. */
  readonly chatTheme: NawahTheme
  /** This device's wallpaper photo (a JPEG data URL), shown instead of the theme's wallpaper. */
  readonly wallpaperImage: string | null
  /** The Threads list, while the address has it open (`?side=threads`): which conversation, the Active/Closed tab, the search. */
  readonly threadsPanel: { readonly conversationId: string; readonly closed: boolean; readonly query: string } | null
  /** The Pinned list, while the address has it open (`side=pins`): which flow (a conversation's main flow, or a thread). One side sheet at a time. */
  readonly pinsPanel: { readonly conversationId: string; readonly threadRootId: string | null } | null
  /** Renaming the open thread: the name so far. */
  readonly threadRename: string | null
  /** Writing a new thread's first message in this conversation (Threads › New thread, or a Bot chat on a phone). */
  readonly startingThread: string | null
  /** Search from every screen, in the chat list's place; null while it is closed. */
  readonly find: {
    readonly query: string
    readonly kind: import("../features/shell/find.ts").FindKind | null
    /** Only in this chat. */
    readonly inside?: import("../features/shell/find.ts").Inside | undefined
  } | null
  /** What I looked for last, newest first. Kept on this device, and gone with the account. */
  readonly lastSearches: ReadonlyArray<string>
  /** Chats being selected in the list (`homeRowKey`); null when not selecting. */
  readonly picking: ReadonlyArray<string> | null
  /** Which chats the list shows. */
  readonly listKind: import("./select.ts").ListKind
  /** A Bot chat's threads search, and its phone drawer. */
  readonly botThreadsQuery: string
  /** The message each composer replies to, by draft key (a conversation id, or `t:<rootId>`). */
  readonly replyingTo: Readonly<Record<string, string>>
  /** A recording I walked away from, by the draft key it was made under: it waits there to be sent or thrown away. */
  readonly voiceDrafts: Readonly<Record<string, Picked>>
  /** Links whose preview the composer's × took away, by draft key; cleared when the draft is sent. */
  readonly linkDismissed: Readonly<Record<string, ReadonlyArray<string>>>
  /** The message being edited, and the composer (its draft key) that edits it. Its text is the draft under
   *  `editKey(messageId)`, so what was being written there before is still there after. */
  readonly editing: { readonly messageId: string; readonly key: string } | null
  /** Messages deleted here whose Undo is still open: gone from every list, not yet from the server. */
  readonly goneIds: ReadonlyArray<string>
  /** The same for one photo or file of an album (its media id). */
  readonly goneItems: ReadonlyArray<string>
  /** Sends not confirmed yet, by clientId (shown as pending rows; `failed` offers Retry). See composer/send.ts. */
  readonly pending: Readonly<Record<string, Pending>>
  /** How many messages I sent in each conversation or Thread since the app started: its list goes to each one. */
  readonly sentCounts: Readonly<Record<string, number>>
  /** The thread composer's "Also send to room". */
  readonly alsoSendToRoom: boolean
  /** Composers set to "Internal note" (a Room with a Connection), by draft key; absent: Reply, which goes out. */
  readonly internalNote: Readonly<Record<string, boolean>>
  /** The team run side sheet: the Thread root whose run it shows. One side sheet at a time. */
  readonly teamRunPanel: string | null
  /** The draft key whose composer is the full (expanded) editor. */
  readonly fullEditor: string | null
  /** Ask a composer to take focus: bump `n` (Reply, New thread, Mention). */
  readonly composerFocus: { readonly key: string; readonly n: number } | null
  /** The member card: from the members panel (`y` of the row) or a sender hover (`x` set). */
  readonly memberCard: { readonly id: string; readonly y: number; readonly x?: number } | null
  /** Messages from blocked people I chose to Show. */
  readonly shownBlocked: ReadonlyArray<string>
  /** Files of a message the server refused for its words, on their way back to the sheet they were sent from. */
  readonly filesBack: { readonly key: string; readonly files: ReadonlyArray<Picked>; readonly caption: string } | null
  /** The last Room of the main Group I had open in a workspace: its company tab opens it on a wide screen. Kept on this device. */
  readonly lastRoomId: string | null
  /** The last tab I used in a workspace, Settings left out: the app opens on it. null: none yet. Kept on this device. */
  readonly lastTab: Tab | null
  /** Beside a wide screen's open conversation the list shows another tab than the conversation's own, until I go elsewhere
   *  (`path`: where I am). Kept on this device, so a reload shows the same. */
  readonly listTab: { readonly path: string; readonly tab: Tab } | null
  /** The open chat folder; null is All chats. Kept on this device. */
  readonly folderId: string | null
  /** The open feed: a folder's id, SAVED_FEED, or null for All. Kept on this device. */
  readonly feedFolderId: string | null
  /** Goes up when the open feed is picked again: the stream goes to its newest post, or back to where I left off. */
  readonly feedTap: number
  /** channelId → its open topic tab (null: All). The composer's topic chip starts from it. */
  readonly channelTopic: Readonly<Record<string, string | null>>
  /**
   * The story viewer: whose ring (a person or Group id) and which story first (null: the first unseen). `only`: play
   * this owner's ring alone (a profile, a quote); else it goes on through the row. `stories`: play these instead of a
   * ring (a profile's kept stories, the archive).
   */
  readonly storyViewer: {
    readonly ownerKey: string
    readonly storyId: string | null
    readonly only: boolean
    readonly stories?: ReadonlyArray<import("@nawah/contracts").Story>
  } | null
  /** The story composer: my own story, or a Group's (`groupId`, posted by one of its admins). */
  readonly storyComposer: {
    readonly groupId: string | null
    /** What it starts with: a photo or video already picked, else a text. */
    readonly file: Picked | null
  } | null
  /** Catch up is open: from which circle on (its key; null: from the first), and `n`, another number each time. */
  readonly catchUp: { readonly from: string | null; readonly n: number } | null
  /** The invite someone accepted before signing in or up: its page then joins and opens it, with no second Join.
   *  `signedUp`: they made their account with it. */
  readonly joined: { readonly code: string; readonly signedUp: boolean } | null
  /** The person who signed up on this device: their first chats come with a little help. Kept on this device. */
  readonly firstRun: string | null
  /** The person who was asked about notifications here, and answered. Kept on this device. */
  readonly notifyAsked: string | null
  /** Who closed which notice of new policies (features/policies/ChangeNotice.tsx). Kept on this device. */
  readonly policyNoticeClosed: string | null
  /** The person who turned notifications on in this browser: nobody else who signs in gets them. Kept on this device. */
  readonly pushFor: string | null
}

/** A message sent here that the server hasn't confirmed (web `Pending`). */
export interface Pending {
  readonly clientId: string
  readonly conversationId: string
  readonly body: string
  readonly threadRootId: string | null
  readonly alsoSentToRoom: boolean
  readonly replyToId: string | null
  readonly failed: boolean
  /** No connection: it goes by itself when there is one (`composer/Outbox.tsx`). */
  readonly waiting?: boolean
  /** Why, in words. */
  readonly error?: string
  /** A poll, to-do list, location or contact; media is sent from `files` once they are uploaded. */
  readonly content?: NewContent | null
  /** Files to upload first (shown on the pending bubble), then sent as one media message. */
  readonly files?: ReadonlyArray<Picked>
  /** Upload progress of `files`, 0–1. */
  readonly progress?: number
  /** A channel post's topic. */
  readonly topicId?: string | null
  /** The link to preview: null when the composer's × took it away; absent lets the server pick the first. */
  readonly linkPreview?: LinkChoice
  /** "internal": a note for the room's members, never sent through a Connection. Always said, so no kind of message can
   *  forget it. */
  readonly visibility: "internal" | null
  /** The server doesn't allow a word or link in it (`AgainstRules`): sent again as it is it would only fail again. */
  readonly againstRules?: boolean
  /** Its server may have it: it was asked, and the answer didn't come. */
  readonly tried?: boolean
  /** The part of a long text before this one: this goes after it. */
  readonly after?: string
  /** Stickers over their emoji in `body`. */
  readonly stickers?: ReadonlyArray<MessageSticker>
}

const themePref = readPref("theme")
const wallpaperPref = readPref("chatWallpaper.image")

let state: Ui = {
  sheet: null,
  consent: null,
  newRules: null,
  missing: null,
  groupFailed: null,
  groupTries: 0,
  newOpen: false,
  drafts: {},
  stickerPicks: {},
  recentStickers: parseRecent(readPref("sticker.recent")),
  suggestStickers: readPref("sticker.suggest") !== "0",
  panelTab: readPref("emoji.tab") === "stickers" ? "stickers" : "emoji",
  threadRootId: null,
  selecting: null,
  listWidth: Number(readPref("listWidth")) || 350,
  sideWidth: Number(readPref("threadWidth")) || null,
  listOpen: readPref("listOpen") !== "0",
  membersOpen: readPref("membersOpen") === "1",
  recentEmoji: parseRecent(readPref("emoji.recent")),
  theme: themePref === "light" || themePref === "dark" ? themePref : "system",
  chatTheme: Option.getOrElse(parseTheme(readPref("chatTheme") ?? ""), () =>
    startTheme(knownInfo(savedServer()).rules.accent),
  ),
  wallpaperImage: wallpaperPref?.startsWith("data:image/") ? wallpaperPref : null,
  threadsPanel: null,
  pinsPanel: null,
  threadRename: null,
  startingThread: null,
  find: null,
  lastSearches: parseRecent(readPref("searches")),
  picking: null,
  listKind: "all",
  botThreadsQuery: "",
  replyingTo: {},
  voiceDrafts: {},
  linkDismissed: {},
  editing: null,
  goneIds: [],
  goneItems: [],
  pending: {},
  sentCounts: {},
  alsoSendToRoom: false,
  internalNote: {},
  teamRunPanel: null,
  fullEditor: null,
  composerFocus: null,
  memberCard: null,
  shownBlocked: [],
  filesBack: null,
  lastRoomId: readPref("lastRoom"),
  lastTab: tabNamed(readPref("lastTab")),
  listTab: parseListTab(readPref("listTab")),
  folderId: readPref("folder"),
  feedFolderId: readPref("feedFolder"),
  feedTap: 0,
  channelTopic: {},
  storyViewer: null,
  storyComposer: null,
  catchUp: null,
  joined: null,
  firstRun: readPref("firstRun"),
  notifyAsked: readPref("notifyAsked"),
  policyNoticeClosed: readPref("policyNotice"),
  pushFor: readPref("pushFor"),
}

/** Fields kept on this device, with their localStorage key and encoding. */
const persisted: { readonly [K in keyof Ui]?: readonly [string, (v: Ui[K]) => string | null] } = {
  listWidth: ["listWidth", String],
  // The name it had when only a Thread stood there.
  sideWidth: ["threadWidth", (v) => (v === null ? null : String(v))],
  listOpen: ["listOpen", (v) => (v ? "1" : "0")],
  membersOpen: ["membersOpen", (v) => (v ? "1" : "0")],
  recentEmoji: ["emoji.recent", (v) => JSON.stringify(v)],
  lastSearches: ["searches", (v) => (v.length === 0 ? null : JSON.stringify(v))],
  recentStickers: ["sticker.recent", (v) => JSON.stringify(v)],
  suggestStickers: ["sticker.suggest", (v) => (v ? "1" : "0")],
  panelTab: ["emoji.tab", (v) => v],
  theme: ["theme", (v) => v],
  chatTheme: ["chatTheme", (v) => (v.name === SERVER_THEME ? null : JSON.stringify(v))],
  wallpaperImage: ["chatWallpaper.image", (v) => v],
  lastRoomId: ["lastRoom", (v) => v],
  lastTab: ["lastTab", (v) => v],
  listTab: ["listTab", (v) => (v === null ? null : JSON.stringify([v.path, v.tab]))],
  folderId: ["folder", (v) => v],
  feedFolderId: ["feedFolder", (v) => v],
  firstRun: ["firstRun", (v) => v],
  notifyAsked: ["notifyAsked", (v) => v],
  policyNoticeClosed: ["policyNotice", (v) => v],
  pushFor: ["pushFor", (v) => v],
}

/** The state of an account that has done nothing here yet. */
const initial = state

const listeners = new Set<() => void>()
export const subscribeUi = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

export const getUi = () => state

/** Merges a patch (or the patch `f` returns) and saves the persisted fields it changed. */
export const setUi = (patch: Partial<Ui> | ((ui: Ui) => Partial<Ui>)) => {
  const p = typeof patch === "function" ? patch(state) : patch
  const next = { ...state, ...p }
  for (const k of Object.keys(p) as Array<keyof Ui>) {
    const entry = persisted[k] as readonly [string, (v: unknown) => string | null] | undefined
    if (entry && next[k] !== state[k]) writePref(entry[0], entry[1](next[k]))
  }
  state = next
  listeners.forEach((l) => l())
}

// Everything the last account left in memory goes; what is kept on this device stays.
onForgetAccount(() => {
  const { joined } = state // set by the sign-in or sign-up that is under way
  const device = Object.fromEntries((Object.keys(persisted) as Array<keyof Ui>).map((k) => [k, state[k]]))
  setUi({ ...initial, ...device, joined })
})
onForgetPerson(() => setUi({ lastSearches: [] }))

/** A slice of the UI state; re-renders when it changes (return a stored value or a primitive, not a new object). */
export const useUi = <A>(select: (ui: Ui) => A): A => useSyncExternalStore(subscribeUi, () => select(state))

export const openSheet = (sheet: Sheet | null) => setUi({ sheet })
/** New Bot from its first question; `homeGroupId`: for that Group. */
export const openNewBot = (homeGroupId?: string) =>
  setUi({
    newOpen: false,
    sheet: { _tag: "NewBot", pages: [{ _tag: "job" }], ...(homeGroupId ? { homeGroupId } : {}) },
  })
export const setDraft = (key: string, text: string) => setUi((u) => ({ drafts: { ...u.drafts, [key]: text } }))
