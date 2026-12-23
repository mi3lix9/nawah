import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { RuntimeMode } from "./bot.ts"
import { ApiError } from "./errors.ts"
import { ChatRef } from "./folders.ts"
import { BotId, ChannelId, ConversationId, GroupId, MemberId, MessageId, Millis, PersonId } from "./ids.ts"

// Bot summaries (specs/bot-summaries/SPEC.md). A Bot reads a busy chat once (a reading); the server shows each person
// what matters to them, in messages only they see. Everything here is an RPC group of its own, with a live stream of its
// own: an installed app that doesn't know it never gets an event it can't decode.

export const ReadingId = Schema.String.pipe(Schema.brand("ReadingId"))
export type ReadingId = typeof ReadingId.Type
export const ReadingItemId = Schema.String.pipe(Schema.brand("ReadingItemId"))
export type ReadingItemId = typeof ReadingItemId.Type
export const PrivateMessageId = Schema.String.pipe(Schema.brand("PrivateMessageId"))
export type PrivateMessageId = typeof PrivateMessageId.Type
export const ChannelStoryId = Schema.String.pipe(Schema.brand("ChannelStoryId"))
export type ChannelStoryId = typeof ChannelStoryId.Type

export const DEFAULT_READING_MIN = 30
export const DEFAULT_READINGS_PER_DAY = 10
/** Nobody wrote for this long: a busy chat is quiet enough to read. */
export const READING_PAUSE_MINUTES = 10
export const MAX_READING_ITEMS = 20
export const MAX_STORY_PAGES = 6
export const MAX_EXCEPTION_LENGTH = 200
export const MAX_ASK_LENGTH = 2000

// ---- 2 · Readings ------------------------------------------------------------------------------------------

/** `promise`: a loose end, something `people[0]` said they would do (§5). */
export const ReadingItemKind = Schema.Literals(["needs", "decided", "done", "coming", "fyi", "promise"])
export type ReadingItemKind = typeof ReadingItemKind.Type

/** One item of a `ReadingDraft`. The server drops every item without a valid source. */
export const ReadingItemDraft = Schema.Struct({
  kind: ReadingItemKind,
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  text: Schema.String.check(Schema.isMaxLength(280)),
  /** Whom it is about. `needs`: who must act. `promise`: who promised, then to whom. */
  people: Schema.Array(MemberId).check(Schema.isMaxLength(10)),
  due: Schema.NullOr(Millis),
  /** The messages it comes from, in this conversation and inside this reading. */
  sources: Schema.Array(MessageId).check(Schema.isMinLength(1), Schema.isMaxLength(10)),
})
export type ReadingItemDraft = typeof ReadingItemDraft.Type

/**
 * A reading's result: the turn's final reply is this and nothing else, as one JSON object. The turn has no tools; one that
 * uses any is discarded whole. The reply itself is never shown or stored.
 */
export const ReadingDraft = Schema.Struct({
  /** The Now line. */
  now: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(90)),
  items: Schema.Array(ReadingItemDraft).check(Schema.isMaxLength(MAX_READING_ITEMS)),
  /** Items of the last reading that this one settles (a promise that was kept). */
  closes: Schema.Array(ReadingItemId).check(Schema.isMaxLength(MAX_READING_ITEMS)),
})
export type ReadingDraft = typeof ReadingDraft.Type

/** An item as one person gets it. Its text is plain text: never links, never images. */
export const ReadingItem = Schema.Struct({
  id: ReadingItemId,
  conversationId: ConversationId,
  /** The chat's name for this person, for lists across chats. */
  chatName: Schema.String,
  kind: ReadingItemKind,
  title: Schema.String,
  text: Schema.String,
  /** It names this person: "Needs you". */
  mine: Schema.Boolean,
  due: Schema.NullOr(Millis),
  /** The source to jump to, with its timeline position and the thread it is a reply in, for a message not loaded yet. */
  messageId: MessageId,
  seq: Schema.Number,
  threadRootId: Schema.NullOr(MessageId),
  createdAt: Millis,
})
export type ReadingItem = typeof ReadingItem.Type

/** The status in the chat list. Clients show it while `throughSeq` is the chat's last message; then the message is back. */
export const NowLine = Schema.Struct({
  conversationId: ConversationId,
  text: Schema.String,
  throughSeq: Schema.Number,
  /** Someone waits on this person here. */
  needsMe: Schema.Boolean,
  due: Schema.NullOr(Millis),
})
export type NowLine = typeof NowLine.Type

// ---- 1 · Private messages ----------------------------------------------------------------------------------

export const PrivateContent = Schema.Union([
  /** At the unread line of a busy chat. */
  Schema.TaggedStruct("topics", { items: Schema.Array(ReadingItem), unread: Schema.Number }),
  /** A follow-up and its answer. `answer` null: the Bot is working on it. */
  Schema.TaggedStruct("answer", {
    question: Schema.String,
    answer: Schema.NullOr(Schema.String),
    /** Only messages this person can open. `seq` and `threadRootId` as in `ReadingItem`. */
    sources: Schema.Array(
      Schema.Struct({
        messageId: MessageId,
        seq: Schema.Number,
        threadRootId: Schema.NullOr(MessageId),
        label: Schema.String,
      }),
    ),
    failed: Schema.Boolean,
  }),
  /** A promise this person made, above the message box from the next day. */
  Schema.TaggedStruct("loose-end", { item: ReadingItem }),
])
export type PrivateContent = typeof PrivateContent.Type

/** Only its person ever gets it. It is not a Message: no unread count, search, reactions, pins or forwards. */
export const PrivateMessage = Schema.Struct({
  id: PrivateMessageId,
  conversationId: ConversationId,
  /** Whose it is. For the "Only you see this" header. */
  botId: BotId,
  botName: Schema.String,
  /** The Bot's owner, who can see follow-ups on their computer. */
  ownerId: PersonId,
  ownerName: Schema.String,
  /** The timeline position it follows. */
  afterSeq: Schema.Number,
  content: PrivateContent,
  createdAt: Millis,
})
export type PrivateMessage = typeof PrivateMessage.Type

// ---- Settings ----------------------------------------------------------------------------------------------

/** The Bot owner's summary settings in one Group. Off by default: readings use the owner's plan. */
export const GroupSummaries = Schema.Struct({
  botId: BotId,
  groupId: GroupId,
  enabled: Schema.Boolean,
  minMessages: Schema.Int.check(Schema.isBetween({ minimum: 10, maximum: 500 })),
  perDay: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 48 })),
  followUps: Schema.Boolean,
  /** An admin (`ManageBots`) turned summaries off here; the owner can't turn them on. */
  adminOff: Schema.Boolean,
})
export type GroupSummaries = typeof GroupSummaries.Type

/** What any member may know about a Group's summaries, with their own choices. Null when no Bot reads the Group. */
export const MySummaries = Schema.Struct({
  groupId: GroupId,
  botId: BotId,
  botName: Schema.String,
  ownerName: Schema.String,
  followUps: Schema.Boolean,
  topics: Schema.Boolean,
  nowLine: Schema.Boolean,
  dailyStory: Schema.Boolean,
})
export type MySummaries = typeof MySummaries.Type

// ---- 3 · Your own Bot reads for you ------------------------------------------------------------------------

export const ReadTarget = Schema.Union([
  Schema.TaggedStruct("all-dms", {}),
  Schema.TaggedStruct("all-channels", {}),
  Schema.TaggedStruct("folder", { folderId: Schema.String }),
  Schema.TaggedStruct("dm", { conversationId: ConversationId }),
  /** `topicIds` null: the whole channel. */
  Schema.TaggedStruct("channel", {
    channelId: ChannelId,
    topicIds: Schema.NullOr(Schema.Array(Schema.String).check(Schema.isMaxLength(20))),
  }),
])
export type ReadTarget = typeof ReadTarget.Type

const Targets = Schema.Array(ReadTarget).check(Schema.isMaxLength(200))

/** `never` always wins. Both start empty: nothing is read. */
export const ReadsForMe = Schema.Struct({
  /** My own Bot that does it; null: none. */
  botId: Schema.NullOr(BotId),
  reads: Targets,
  never: Targets,
})
export type ReadsForMe = typeof ReadsForMe.Type

export const ReadsForMeState = Schema.Struct({
  ...ReadsForMe.fields,
  /** What the lists come to now. Groups in folders are never read by it. */
  dms: Schema.Number,
  channels: Schema.Number,
  groupsSkipped: Schema.Number,
})
export type ReadsForMeState = typeof ReadsForMeState.Type

// ---- 4 · Quiet until ---------------------------------------------------------------------------------------

/** What still gets through a muted chat. */
export const MuteExceptions = Schema.Struct({
  chat: ChatRef,
  /** @mentions of me and replies to me. No AI. */
  mentions: Schema.Boolean,
  /** Someone waits on me without a mention. The Group's Bot checks. */
  aboutMe: Schema.Boolean,
  /** In my own words, "" for none. The Bot's owner can read them. */
  words: Schema.String.check(Schema.isMaxLength(MAX_EXCEPTION_LENGTH)),
})
export type MuteExceptions = typeof MuteExceptions.Type

/** Why a muted chat notified. */
export const NotifyReason = Schema.Literals(["message", "mention", "reply", "about-me", "words"])
export type NotifyReason = typeof NotifyReason.Type

// ---- 5 · The daily story -----------------------------------------------------------------------------------

export const DailyStorySettings = Schema.Struct({
  morning: Schema.NullOr(Schema.String.check(Schema.isPattern(/^([01]\d|2[0-3]):[0-5]\d$/))),
  evening: Schema.NullOr(Schema.String.check(Schema.isPattern(/^([01]\d|2[0-3]):[0-5]\d$/))),
  timeZone: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
})
export type DailyStorySettings = typeof DailyStorySettings.Type

export const DailyStoryPage = Schema.Struct({
  kind: Schema.Literals(["waiting", "today", "done", "channels"]),
  items: Schema.Array(ReadingItem),
})
export type DailyStoryPage = typeof DailyStoryPage.Type

/** Built by the server from this person's items, without a Bot. Never without items. */
export const DailyStory = Schema.Struct({
  slot: Schema.Literals(["morning", "evening"]),
  pages: Schema.Array(DailyStoryPage),
  createdAt: Millis,
  viewed: Schema.Boolean,
})
export type DailyStory = typeof DailyStory.Type

// ---- 6 · Channel stories -----------------------------------------------------------------------------------

/** A Bot's settings in one channel: the same page as `BotGroupPlace`. null: "Same as Bot". */
export const BotChannelPlace = Schema.Struct({
  botId: BotId,
  channelId: ChannelId,
  channelName: Schema.String,
  mode: Schema.NullOr(RuntimeMode),
  /** When other admins ask. */
  memberMode: Schema.NullOr(RuntimeMode),
  instructions: Schema.String.check(Schema.isMaxLength(4000)),
  writePosts: Schema.Boolean,
  /** Off until the owner turns it on. */
  publishStories: Schema.Boolean,
  /** "Ask me before it publishes"; null: the Bot's `proactivePost` gate. */
  askFirst: Schema.NullOr(Schema.Boolean),
})
export type BotChannelPlace = typeof BotChannelPlace.Type

/** What the Bot hands in with the MCP tool `channel_story_publish`. */
export const ChannelStoryPageDraft = Schema.Struct({
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  text: Schema.String.check(Schema.isMaxLength(280)),
  /** The post it links to; its topic decides who sees the page. */
  postId: MessageId,
})
export type ChannelStoryPageDraft = typeof ChannelStoryPageDraft.Type

export const ChannelStory = Schema.Struct({
  id: ChannelStoryId,
  channelId: ChannelId,
  channelName: Schema.String,
  botName: Schema.String,
  /** Only the pages of topics this person follows; never empty. */
  pages: Schema.Array(ChannelStoryPageDraft).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_STORY_PAGES)),
  createdAt: Millis,
  expiresAt: Millis,
  viewed: Schema.Boolean,
  /** I administer the channel: I may delete it. */
  canDelete: Schema.Boolean,
})
export type ChannelStory = typeof ChannelStory.Type

// ---- Live --------------------------------------------------------------------------------------------------

/** Clients refetch on `Changed`, so a new area is a new literal here only with a new RPC version. */
export const SummaryEvent = Schema.Union([
  Schema.TaggedStruct("PrivateMessageUpserted", { message: PrivateMessage }),
  Schema.TaggedStruct("PrivateMessageRemoved", { id: PrivateMessageId, conversationId: ConversationId }),
  /** null: no line any more. */
  Schema.TaggedStruct("NowLineChanged", { conversationId: ConversationId, line: Schema.NullOr(NowLine) }),
  Schema.TaggedStruct("Changed", {
    what: Schema.Literals(["group-settings", "reads-for-me", "daily-story", "channel-stories", "mute-exceptions"]),
  }),
])
export type SummaryEvent = typeof SummaryEvent.Type

// ---- RPCs --------------------------------------------------------------------------------------------------

const rpc = <const Tag extends string, const P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: ApiError })

export const SummaryRpcs = RpcGroup.make(
  Rpc.make("summaries.subscribe", { success: SummaryEvent, error: ApiError, stream: true }),
  /** Every Now line I may see, for the chat list. */
  rpc("summaries.nowLines", {}, Schema.Array(NowLine)),

  // private messages
  /** Mine in one conversation. Opening it also makes the "topics" message when it is due. */
  rpc("privateMessages.list", { conversationId: ConversationId }, Schema.Array(PrivateMessage)),
  /** Gone for good. For a loose end: the promise is settled or was wrong. A question still waiting is cancelled. */
  rpc("privateMessages.close", { id: PrivateMessageId }, Schema.Void),
  /**
   * A follow-up only I and the Bot see. Read-only: the Bot can't run commands for it. Invalid when `botId` isn't the Bot
   * that reads the Group now, or its owner turned follow-ups off: a question never goes to another Bot than the one it
   * was written to. The same `clientId` again answers the first message and asks nothing.
   */
  rpc(
    "privateMessages.ask",
    {
      conversationId: ConversationId,
      botId: BotId,
      /** Made by the client, unique among my questions. */
      clientId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
      text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_ASK_LENGTH)),
    },
    PrivateMessage,
  ),

  // settings in a Group
  /**
   * The settings in each Group the Bot is in, for its owner. Whoever holds `ManageBots` in some of them gets those
   * Groups, as in `bots.places`; anyone else is refused.
   */
  rpc("summaries.groupSettings", { botId: BotId }, Schema.Array(GroupSummaries)),
  /** Left-out keys stay. All but `adminOff` are the owner's; `adminOff` needs `ManageBots`. One Bot reads per Group. */
  rpc(
    "summaries.setGroupSettings",
    {
      botId: BotId,
      groupId: GroupId,
      patch: Schema.Struct({
        enabled: Schema.optionalKey(GroupSummaries.fields.enabled),
        minMessages: Schema.optionalKey(GroupSummaries.fields.minMessages),
        perDay: Schema.optionalKey(GroupSummaries.fields.perDay),
        followUps: Schema.optionalKey(GroupSummaries.fields.followUps),
        adminOff: Schema.optionalKey(GroupSummaries.fields.adminOff),
      }),
    },
    GroupSummaries,
  ),
  rpc("summaries.mine", { groupId: GroupId }, Schema.NullOr(MySummaries)),
  rpc(
    "summaries.setMine",
    {
      groupId: GroupId,
      patch: Schema.Struct({
        topics: Schema.optionalKey(Schema.Boolean),
        nowLine: Schema.optionalKey(Schema.Boolean),
        dailyStory: Schema.optionalKey(Schema.Boolean),
      }),
    },
    MySummaries,
  ),

  // your own Bot reads for you
  rpc("readsForMe.get", {}, ReadsForMeState),
  rpc("readsForMe.set", ReadsForMe.fields, ReadsForMeState),
  /** People in this DM whose own Bot reads it, for the line in the chat's info. Never me. */
  rpc("readsForMe.readers", { conversationId: ConversationId }, Schema.Array(PersonId)),

  // quiet until
  rpc("muteExceptions.get", { chat: ChatRef }, MuteExceptions),
  rpc("muteExceptions.set", MuteExceptions.fields, MuteExceptions),

  // the daily story
  rpc("dailyStory.get", {}, Schema.NullOr(DailyStory)),
  rpc("dailyStory.viewed", {}, Schema.Void),
  rpc("dailyStory.settings", {}, DailyStorySettings),
  rpc("dailyStory.setSettings", DailyStorySettings.fields, DailyStorySettings),

  // channel stories
  /** The Bot's settings in each channel it administers. Its owner only. */
  rpc("bots.channelPlaces", { botId: BotId }, Schema.Array(BotChannelPlace)),
  rpc(
    "bots.setChannelPlace",
    {
      botId: BotId,
      channelId: ChannelId,
      patch: Schema.Struct({
        mode: Schema.optionalKey(BotChannelPlace.fields.mode),
        memberMode: Schema.optionalKey(BotChannelPlace.fields.memberMode),
        instructions: Schema.optionalKey(BotChannelPlace.fields.instructions),
        writePosts: Schema.optionalKey(BotChannelPlace.fields.writePosts),
        publishStories: Schema.optionalKey(BotChannelPlace.fields.publishStories),
        askFirst: Schema.optionalKey(BotChannelPlace.fields.askFirst),
      }),
    },
    BotChannelPlace,
  ),
  rpc("channelStories.list", {}, Schema.Array(ChannelStory)),
  rpc("channelStories.viewed", { id: ChannelStoryId }, Schema.Void),
  rpc("channelStories.delete", { id: ChannelStoryId }, Schema.Void),
)

/** `NAWAH_SUMMARIES`. `groups`: nobody's own Bot reads DMs or channels for them. An older server sends no key: off. */
export const SummariesRule = Schema.Literals(["on", "groups", "off"])
export type SummariesRule = typeof SummariesRule.Type
export const SummariesRuleKey = SummariesRule.pipe(Schema.withDecodingDefaultKey(Effect.succeed("off" as const)))
