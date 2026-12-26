import { Effect, Schema } from "effect"
import { ChannelId, ConversationId, GroupId, MessageId, Millis } from "./ids.ts"

// Chat folders, pinned chats and mute, after Telegram's dialog filters (core.telegram.org/api/folders).
// They belong to my account: every app of mine sees the same ones, and `FoldersChanged` keeps them in step.

/** A Folder (`fo_…`). */
export const FolderId = Schema.String.pipe(Schema.brand("FolderId"))
export type FolderId = typeof FolderId.Type

/** One row of the home list: a 1:1, Bot or room conversation's row, or a whole Group's. */
export const ChatRef = Schema.Union([
  Schema.TaggedStruct("Conversation", { id: ConversationId }),
  Schema.TaggedStruct("Group", { id: GroupId }),
])
export type ChatRef = typeof ChatRef.Type

export const chatRefKey = (c: ChatRef): string => (c._tag === "Group" ? `g:${c.id}` : `c:${c.id}`)
export const sameChat = (a: ChatRef, b: ChatRef): boolean => a._tag === b._tag && a.id === b.id

/** Telegram's free limits. */
export const MAX_FOLDERS = 10
/** Chats picked one by one, per list (included, excluded, pinned). */
export const MAX_FOLDER_CHATS = 100
/** Pinned chats in All chats. */
export const MAX_PINNED = 5
export const FOLDER_NAME_MAX = 12

/** 1–12 characters, no control characters, no space at either end. */
export const FolderName = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(FOLDER_NAME_MAX),
  Schema.isPattern(/^\S(?:[^\p{Cc}]*\S)?$/u),
)
/** One emoji, used as the folder's icon. */
export const FolderEmoji = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16))

export const FolderChannel = Schema.Struct({
  channelId: ChannelId,
  topicIds: Schema.NullOr(Schema.Array(Schema.String).check(Schema.isMaxLength(20))),
})
export type FolderChannel = typeof FolderChannel.Type

const ChatList = Schema.Array(ChatRef).check(Schema.isMaxLength(MAX_FOLDER_CHATS))

/** Which chats a folder takes by type. A Group (any room count) is "groups"; a room never shows alone. */
export const FolderTypes = Schema.Struct({
  /** 1:1 chats with people in my Contacts. */
  contacts: Schema.Boolean,
  /** 1:1 chats with people not in my Contacts. */
  nonContacts: Schema.Boolean,
  groups: Schema.Boolean,
  /** Bot chats. */
  bots: Schema.Boolean,
  /** Every channel I subscribe to. Older servers and clients send no key: off. */
  channels: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type FolderTypes = typeof FolderTypes.Type

/** What a person edits: everything but the id and the place in the bar. */
export const FolderDraft = Schema.Struct({
  name: FolderName,
  emoji: Schema.NullOr(FolderEmoji),
  types: FolderTypes,
  /** Always in the folder, whatever its types. */
  include: ChatList,
  /** Never in the folder (a pin still wins). */
  exclude: ChatList,
  /** Hide chats with nothing unread and no @mention. */
  excludeRead: Schema.Boolean,
  /** Hide muted chats. */
  excludeMuted: Schema.Boolean,
  /** Pinned in this folder, top first. Always shown, above the rest. */
  pinned: ChatList,
  /**
   * Channels picked one by one, whole (`topicIds` null) or only some of their topics. Kept apart from `include` so
   * clients from before channels still decode a folder. In Chats this shows the channels set to Chats or Both; as a
   * Feed tab, their posts.
   */
  channels: Schema.Array(FolderChannel)
    .check(Schema.isMaxLength(MAX_FOLDER_CHATS))
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type FolderDraft = typeof FolderDraft.Type

export const Folder = Schema.Struct({ id: FolderId, ...FolderDraft.fields })
export type Folder = typeof Folder.Type

/** All my folders in bar order (All chats is not one of them: it always comes first), and my All-chats pins. */
export const FolderState = Schema.Struct({
  folders: Schema.Array(Folder),
  pinned: Schema.Array(ChatRef).check(Schema.isMaxLength(MAX_PINNED)),
})
export type FolderState = typeof FolderState.Type

export const EMPTY_FOLDERS: FolderState = { folders: [], pinned: [] }

/** `mutedUntil` for "Forever" (the largest Date). */
export const MUTE_FOREVER = 8_640_000_000_000_000

export const isMuted = (mutedUntil: number | null, now: number): boolean => mutedUntil !== null && mutedUntil > now

/** Home rows from a server before mute send no key: not muted. */
export const MutedUntil = Schema.NullOr(Millis).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)))

/** What `chats.mute` takes: a home row's chat, a Room (by its conversation), or one thread (by its root message). */
export const MuteRef = Schema.Union([...ChatRef.members, Schema.TaggedStruct("Thread", { id: MessageId })])
export type MuteRef = typeof MuteRef.Type

/**
 * How much a chat tells me, until I change it. A Room without a level of its own follows its Group.
 * - `all`: every message notifies me. Badge: it counts while anything is unread.
 * - `mentions`: only @mentions of me (`@everyone`, `@room` and my roles too) and replies to me. Badge: it counts only
 *   while one of those is unread.
 * - `nothing`: nothing notifies me but Approvals. Badge: it never counts; new mentions and replies are still listed in
 *   my Inbox, already read, so they don't count there either.
 *
 * `unread`, `mentioned` and `unreadRooms` stay true to what I haven't read at every level, so a row can still show it
 * quietly; what counts is `countsUnread`. A timed mute goes on top: while it runs, a message has to pass both (what a
 * mute lets through never passes `nothing`), and the chat doesn't count.
 */
export const NotifyLevel = Schema.Literals(["all", "mentions", "nothing"])
export type NotifyLevel = typeof NotifyLevel.Type

/** A chat's level as a field; older servers send no key: `all`. */
export const NotifyLevelField = NotifyLevel.pipe(Schema.withDecodingDefaultKey(Effect.succeed<NotifyLevel>("all")))
/** A Room's own level as a field; null (also from older servers): it follows its Group. */
export const RoomLevelField = Schema.NullOr(NotifyLevel).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)))

/** Does a chat (or Room) with this level and mute count in a badge now? */
export const countsUnread = (
  state: { readonly unread: boolean; readonly mentioned: boolean },
  level: NotifyLevel,
  mutedUntil: number | null,
  now: number,
): boolean =>
  !isMuted(mutedUntil, now) && (level === "all" ? state.unread : level === "mentions" ? state.mentioned : false)
