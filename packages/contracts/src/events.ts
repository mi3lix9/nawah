import { Effect, Schema } from "effect"
import { Automation, AutomationId, AutomationRun, Connection, ConnectionId, TeamRun } from "./agents.ts"
import { Approval, Bot, BotStatus, TodoItem, TurnStep } from "./bot.ts"
import { HomeRow, ReadMarker, Receipt } from "./conversation.ts"
import { FolderState, MutedUntil } from "./folders.ts"
import { StatusRulesState } from "./statusRules.ts"
import { Group, GroupMember, Room, Section } from "./group.ts"
import { ChannelLink, ChannelRow, FeedPrefs } from "./channel.ts"
import { BotId, ChannelId, ConversationId, GroupId, MemberId, MessageId, Millis, TurnId } from "./ids.ts"
import { InboxItem } from "./inbox.ts"
import { Message } from "./message.ts"
import { CustomStatus, LastSeen, Person, Presence } from "./person.ts"
import { Story, StoryId, StoryOwner, StorySettings } from "./story.ts"

/**
 * What the server pushes on `events.subscribe`. A person only gets events for
 * conversations, Groups, Bots and inbox items they can see.
 */
export const LiveEvent = Schema.Union([
  /** Created, edited, deleted (body emptied), reacted, streamed, or thread counters changed. */
  Schema.TaggedStruct("MessageUpserted", { message: Message }),
  /** A thread's replies are gone; its root stays (a MessageUpserted of it follows). */
  Schema.TaggedStruct("ThreadDeleted", { conversationId: ConversationId, rootMessageId: MessageId }),
  /** I started or stopped following a thread (by hand, by posting in it, or by being @mentioned there), or muted it. */
  Schema.TaggedStruct("ThreadSubscribed", {
    conversationId: ConversationId,
    rootMessageId: MessageId,
    subscribed: Schema.Boolean,
    /** As ThreadSummary's. */
    mutedUntil: MutedUntil,
  }),
  /** I read a conversation (sent to my own sessions). */
  Schema.TaggedStruct("Read", { marker: ReadMarker }),
  /**
   * Another member's delivered or read mark moved. Sent only to people who wrote a
   * main-flow message the move covers, so a big room doesn't fan out to everyone.
   */
  Schema.TaggedStruct("ReceiptChanged", { conversationId: ConversationId, receipt: Receipt }),
  /** A conversation or Group appeared in, or changed on, this person's home list. */
  Schema.TaggedStruct("HomeRowUpserted", { row: HomeRow }),
  Schema.TaggedStruct("HomeRowRemoved", {
    conversationId: Schema.NullOr(ConversationId),
    groupId: Schema.NullOr(GroupId),
  }),
  Schema.TaggedStruct("GroupChanged", {
    group: Group,
    sections: Schema.Array(Section),
    rooms: Schema.Array(Room),
    /** Channels linked into the Group, shown with its rooms. Older servers send no key. */
    channelLinks: Schema.Array(ChannelLink).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  }),
  Schema.TaggedStruct("MemberChanged", { member: GroupMember, removed: Schema.Boolean }),
  Schema.TaggedStruct("PresenceChanged", {
    memberId: MemberId,
    presence: Presence,
    dnd: Schema.Boolean,
    /** Only on my own presence (see `Status.dndUntil`). */
    dndUntil: Schema.NullOr(Millis).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
    custom: Schema.NullOr(CustomStatus),
    /** As the viewer may see it (see `Status.lastSeen`). */
    lastSeen: Schema.NullOr(LastSeen).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  }),
  /**
   * A person's name or photo changed; sent to them and to everyone who shares a conversation with them. A viewer who
   * may not see their photo gets `photoUpdatedAt: null`, and `contact` is always null (the client keeps its own).
   */
  Schema.TaggedStruct("PersonChanged", { person: Person }),
  /** Someone is writing in the conversation's main flow, or in the thread `threadRootId` when set. */
  Schema.TaggedStruct("Typing", {
    conversationId: ConversationId,
    threadRootId: Schema.NullOr(MessageId),
    memberId: MemberId,
  }),
  /** `bot` comes along when the Bot itself changed: it replaces every copy the client holds. */
  Schema.TaggedStruct("BotStatusChanged", { status: BotStatus, bot: Schema.optionalKey(Bot) }),
  /** Never sent since Bots run only on their owner's computer; stays so an older server's event still decodes. */
  Schema.TaggedStruct("RunnerStatusChanged", { status: BotStatus }),
  /** A step of a Bot turn; also stored as a "bot-step" message in the Task thread. */
  Schema.TaggedStruct("BotStep", { botId: BotId, turnId: TurnId, replyMessageId: MessageId, step: TurnStep }),
  /** The turn's to-do list, whole. Not stored: it lives while the turn runs. */
  Schema.TaggedStruct("BotTodos", {
    botId: BotId,
    turnId: TurnId,
    replyMessageId: MessageId,
    items: Schema.Array(TodoItem),
  }),
  Schema.TaggedStruct("ApprovalUpserted", { approval: Approval }),
  Schema.TaggedStruct("InboxCreated", { item: InboxItem }),
  /** My folders or pins changed (sent to my own sessions), whole. */
  Schema.TaggedStruct("FoldersChanged", { state: FolderState }),
  /** My status rules, places or the active rule changed (sent to my own sessions), whole. */
  Schema.TaggedStruct("StatusRulesChanged", { state: StatusRulesState }),
  /** One of my Bots' automations changed or ran (sent to the Bot's owner). */
  Schema.TaggedStruct("AutomationUpserted", { automation: Automation }),
  Schema.TaggedStruct("AutomationRemoved", { id: AutomationId, botId: BotId }),
  Schema.TaggedStruct("AutomationRunUpserted", { run: AutomationRun }),
  /** A team run in a conversation I'm in started, moved a step, or ended. */
  Schema.TaggedStruct("TeamRunUpserted", { run: TeamRun }),
  /** A Group's Connection changed (sent to its members; `address` only to admins). */
  Schema.TaggedStruct("ConnectionUpserted", { connection: Connection }),
  Schema.TaggedStruct("ConnectionRemoved", { id: ConnectionId, groupId: GroupId }),
  /** A channel appeared in, or changed on, my lists (joined, new post, settings, my membership, a link I can read). */
  Schema.TaggedStruct("ChannelUpserted", { row: ChannelRow }),
  /** I left, was removed, or the channel was deleted. */
  Schema.TaggedStruct("ChannelRemoved", { channelId: ChannelId }),
  Schema.TaggedStruct("FeedPrefsChanged", { prefs: FeedPrefs }),
  /** I saved or unsaved a channel post (from another device). */
  Schema.TaggedStruct("SavedPostChanged", { messageId: MessageId, saved: Schema.Boolean }),
  /** A story I may see was posted or changed (viewed, reacted, kept, counts). The client files it into its ring. */
  Schema.TaggedStruct("StoryUpserted", { story: Story }),
  /** Deleted, expired early, or I may no longer see it. */
  Schema.TaggedStruct("StoryRemoved", { storyId: StoryId, owner: StoryOwner }),
  /** My story settings changed (from another device). */
  Schema.TaggedStruct("StorySettingsChanged", { settings: StorySettings }),
])
export type LiveEvent = typeof LiveEvent.Type
