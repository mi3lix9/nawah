import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { BotAvatar } from "./botAvatar.ts"
import {
  Answers,
  Approval,
  ApprovalDecision,
  ApprovalRule,
  Bot,
  BotSkill,
  BotActivityItem,
  BotGroupPlace,
  BotKind,
  BotKindChanges,
  BotRunner,
  BotGrant,
  BotRequest,
  BotWithStatus,
  ChatAccess,
  GrantLevel,
  GrantSubjectKind,
  GroupBot,
  Instructions,
  LevelCaps,
  ModelSelection,
  PlaceInstructions,
  Soul,
  ChatMode,
  GuestAccess,
  RequestAnswer,
  UseAccess,
  ReplyIn,
  RuntimeMode,
  T3Model,
} from "./bot.ts"
import {
  Channel,
  ChannelAbout,
  ChannelHandle,
  ChannelLink,
  ChannelMembership,
  ChannelName,
  ChannelPreview,
  ChannelRow,
  ChannelShowIn,
  ChannelSubscriber,
  ChannelTopic,
  ChannelVisibility,
  FeedCursor,
  SavedCursor,
  SavedPost,
  FeedPrefs,
  MAX_CHANNEL_TOPICS,
} from "./channel.ts"
import { Connector, ConnectorLink, T3Project } from "./connector.ts"
import { Conversation, ConversationMembers, HomeRow, MessageReceipt, Receipt } from "./conversation.ts"
import { ApiError } from "./errors.ts"
import {
  AddedPeople,
  DeletedGroup,
  InviteCursor,
  InviteList,
  MAX_ADD_PEOPLE,
  MemberCursor,
  MemberPage,
} from "./groupLife.ts"
import { LiveEvent } from "./events.ts"
import {
  MAX_RULE_GROUPS,
  Place,
  PlaceDraft,
  PlaceEventKind,
  PlaceId,
  StatusRuleGroupDraft,
  StatusRuleGroupId,
  StatusRulesState,
} from "./statusRules.ts"
import {
  AgentActivity,
  AskAccess,
  Automation,
  AutomationDraft,
  AutomationId,
  AutomationRun,
  Connection,
  ConnectionDraft,
  ConnectionId,
  Gates,
  Initiative,
  MAX_NOTES_LENGTH,
  MAX_ROLE_LENGTH,
  MessageVisibility,
  OutsideContact,
  RosterEntry,
  TeamLimits,
  TeamRun,
  TeamRunId,
} from "./agents.ts"
import { ChatRef, FolderDraft, FolderId, FolderState, Folder, MAX_FOLDERS, MutedUntil, MuteRef } from "./folders.ts"
import {
  Group,
  GroupMember,
  GroupName,
  GroupPhoto,
  Invite,
  InvitePreview,
  Room,
  RoomIcon,
  RoomKind,
  RoomName,
  RoomTagName,
  RoomTopic,
  MAX_ROOM_TAGS,
  RoomWithUnread,
  Section,
  SectionName,
  MyPermissions,
  RemoverShown,
  SystemMessageSettings,
} from "./group.ts"
import {
  ApprovalId,
  ApprovalRuleId,
  BotId,
  ChannelId,
  BotRequestId,
  ConnectorId,
  ConversationId,
  GroupId,
  InboxItemId,
  MemberId,
  Millis,
  MessageId,
  PersonId,
  RoleId,
  RoomId,
  SectionId,
  SessionId,
  T3ProjectId,
  TurnId,
} from "./ids.ts"
import { InboxItem } from "./inbox.ts"
import { LinkChoice, LinkPreview, LinkUrl } from "./link.ts"
import { TemplateCategory, TemplateDigest } from "./botTemplate.ts"
import { TemplateId, TemplateRef } from "./templateRef.ts"
import {
  ApplyTemplateUpdate,
  GithubTemplates,
  ImportedTemplate,
  ImportFiles,
  MAX_TEMPLATE_TEXT,
  NewBotTemplate,
  SharedTemplate,
  TemplateDraft,
  TemplateEdits,
  TemplatePage,
  TemplatePreview,
  TemplateSort,
  TemplateTab,
  TemplateUpdate,
} from "./templates.ts"
import { LocalId, MAX_POLL_OPTIONS, MediaId, MediaTicket, NewContent } from "./content.ts"
import {
  Message,
  MessageBody,
  MessageCaption,
  NewPost,
  PinnedMessage,
  SharedKind,
  ThreadCursor,
  ThreadSummary,
  ThreadTitle,
} from "./message.ts"
import {
  ContactName,
  CustomStatus,
  DisplayName,
  Handle,
  Person,
  PersonWithStatus,
  SessionInfo,
  Status,
} from "./person.ts"
import { Photo } from "./photo.ts"
import { CompanyGroup, MyServer } from "./server.ts"
import {
  MAX_CLOSE_FRIENDS,
  NewStoryContent,
  Story,
  StoryAudience,
  STORY_CAPTION_MAX,
  StoryFeed,
  StoryHours,
  StoryId,
  StoryOwner,
  StorySettings,
  StoryViewer,
} from "./story.ts"
import {
  BanReason,
  GroupBan,
  MAX_CONTACTS,
  MAX_ROLES,
  Overwrite,
  OverwriteScope,
  OverwriteTarget,
  PermissionSet,
  PrivacyKey,
  PrivacyRule,
  PrivacySettings,
  PrivateRoom,
  Role,
  RoleColor,
  RoleName,
} from "./permissions.ts"
import {
  MAX_MESSAGE_STICKERS,
  MAX_PACK_STICKERS,
  MAX_PACKS,
  StickerCopies,
  StickerDraft,
  StickerId,
  StickerLibrary,
  StickerPack,
  StickerPackId,
  StickerPackName,
  StickerPackShare,
  StickerSpan,
  Sticker,
} from "./sticker.ts"

const Limit = Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 100 }))
/** One browser tab or app instance; bounded so a client can't grow the presence table. */
export const ClientId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))
/** A message `seq` is a Postgres int4; anything else would reach SQL and fail there. */
export const BeforeSeq = Schema.NullOr(
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 2_147_483_647 })),
)
/** A message seq a client reports; finite and int4, so NaN or 1e20 never reach SQL. */
const Seq = Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 2_147_483_647 }))
const Emoji = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16))

export const Password = Schema.String.check(Schema.isMinLength(8), Schema.isMaxLength(200))
export const Email = Schema.String.check(Schema.isPattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/), Schema.isMaxLength(254))

const rpc = <const Tag extends string, Payload extends Schema.Struct.Fields, Success extends Schema.Top>(
  tag: Tag,
  payload: Payload,
  success: Success,
) => Rpc.make(tag, { payload, success, error: ApiError })

/**
 * The client API, served on `GET /rpc` (WebSocket). The socket is opened with a
 * one-use ticket (`/rpc?ticket=…` from `POST /api/auth/ws-ticket`), so every
 * handler runs as `CurrentPerson`. Every handler checks membership.
 */
const KindPayload = {
  botId: BotId,
  kind: BotKind,
  /** Only with "group": its one Group. */
  homeGroupId: Schema.optionalKey(Schema.NullOr(GroupId)),
}
/** Proactive Bots (specs/bot-platform/SPEC.md), a group of its own so NawahRpcs stays under TypeScript's depth limit. */
export const AgentRpcs = RpcGroup.make(
  /** What I am and may do on this server (specs/server-owner/SPEC.md). Here, not in NawahRpcs, for the same depth limit. */
  rpc("server.mine", {}, MyServer),
  /**
   * The workspace's Groups besides its main one, by name (specs/workspace-groups/SPEC.md §2). These four are for its
   * admins (Forbidden for others and on an open server), who needn't be in the Group; none of them lets them in.
   */
  rpc("server.groups", {}, Schema.Array(CompanyGroup)),
  /** A new owner, from the people in that Group. The old one becomes a regular member. Never the main Group. */
  rpc("server.setGroupOwner", { groupId: GroupId, personId: PersonId }, CompanyGroup),
  /** Like `groups.delete`: its owner can still bring it back. Never the main Group. */
  rpc("server.deleteGroup", { groupId: GroupId }, Schema.Void),
  /** The people in that Group, by name: who `server.setGroupOwner` can pick. */
  rpc("server.groupPeople", { groupId: GroupId }, Schema.Array(Person)),

  // messages and Chat requests (here for the same depth limit)
  /**
   * "Delete only for me": the messages are gone on all my devices, and nobody else can tell. In Chats, Bot Chats and
   * rooms I'm in, whoever wrote them; Invalid in a channel. My devices get each as a `MessageUpserted` with `hidden`.
   * A Thread whose root I hide leaves my lists; opened from a mention, it shows its root as deleted.
   */
  rpc(
    "messages.hide",
    { messageIds: Schema.Array(MessageId).check(Schema.isMinLength(1), Schema.isMaxLength(100)) },
    Schema.Void,
  ),
  /**
   * Takes one item out of an album I sent, for everyone. The last one deletes the message (`deletedAt` is then set on
   * the answer). Author only. NotFound when the item isn't in it.
   */
  rpc("messages.deleteItem", { messageId: MessageId, mediaId: MediaId }, Message),
  /**
   * The photos, files, links or voice messages of a conversation, Thread replies too, newest first. Whole messages: an
   * album is one. `beforeSeq` is the last one's `seq`; fewer than `limit` is the end. Whoever may call `messages.list`.
   */
  rpc(
    "messages.shared",
    { conversationId: ConversationId, kind: SharedKind, beforeSeq: BeforeSeq, limit: Limit },
    Schema.Array(Message),
  ),
  /** Accepts a request sent to me (again is fine). They now see my read receipts and presence as my privacy allows. */
  rpc("chats.acceptRequest", { conversationId: ConversationId }, Conversation),
  /** Takes a request off my list with its message. They aren't told, and still can't send another. */
  rpc("chats.deleteRequest", { conversationId: ConversationId }, Schema.Void),
  // proactive Bots (specs/bot-platform/SPEC.md)
  /** The Bot's settings for proactivity, teams and gates. Owner only; left-out keys stay. */
  rpc(
    "agents.updateBot",
    {
      botId: BotId,
      initiative: Schema.optionalKey(Initiative),
      role: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(MAX_ROLE_LENGTH))),
      askAccess: Schema.optionalKey(AskAccess),
      /** Without `gatesFollowMode` (older apps) they count as set by hand: it turns off. */
      gates: Schema.optionalKey(Gates),
      gatesFollowMode: Schema.optionalKey(Schema.Boolean),
      teamLimits: Schema.optionalKey(TeamLimits),
    },
    Bot,
  ),
  /**
   * Moves the Bot to another of my computers, or another project there (null: its own folder). Its running turn stops,
   * waiting ones go along, and its T3 threads start over with the last messages. The old computer may be off or gone.
   * Always-allow rules were given for one computer, prefix rules for one project: `removedRules` is how many ended.
   */
  rpc(
    "bots.move",
    { botId: BotId, connectorId: ConnectorId, t3ProjectId: Schema.NullOr(T3ProjectId) },
    Schema.Struct({ bot: Bot, removedRules: Schema.Int }),
  ),
  /** The Bot's settings in each Group it is in: every Group for its owner, those where I hold `ManageBots` for others. */
  rpc("bots.places", { botId: BotId }, Schema.Array(BotGroupPlace)),
  /** Left-out keys stay. `mode` and `memberMode` are the owner's to set, `limitMode` needs `ManageBots` in the Group. */
  rpc(
    "bots.setPlace",
    {
      botId: BotId,
      groupId: GroupId,
      patch: Schema.Struct({
        mode: Schema.optionalKey(Schema.NullOr(RuntimeMode)),
        memberMode: Schema.optionalKey(Schema.NullOr(RuntimeMode)),
        limitMode: Schema.optionalKey(Schema.NullOr(RuntimeMode)),
        replyIn: Schema.optionalKey(Schema.NullOr(ReplyIn)),
        useAccess: Schema.optionalKey(Schema.NullOr(UseAccess)),
        instructions: Schema.optionalKey(PlaceInstructions),
      }),
    },
    BotGroupPlace,
  ),
  /** The Bots in a Group, for whoever holds `ManageBots` there: whose they are, their modes and limit. */
  rpc("bots.inGroup", { groupId: GroupId }, Schema.Array(GroupBot)),
  /** What `bots.setKind` with the same values would take away; nothing changes. Owner only. */
  rpc("bots.kindChanges", KindPayload, BotKindChanges),
  /**
   * Where the Bot can be used from now on. Owner only. It leaves every place the kind has no room for (`bots.kindChanges`
   * lists them) and its turns there stop. "group" needs `homeGroupId` and, unless the Bot is in it, `AddBots` there.
   */
  rpc("bots.setKind", KindPayload, Bot),
  /**
   * The Bot's long-term notes (its memory), Markdown: its Bot Chat's, or one Group's with `groupId`. Owner only. The Bot
   * reads and writes the notes of the place it is asked in, with notes_* tools.
   */
  rpc("agents.notes", { botId: BotId, groupId: Schema.optionalKey(GroupId) }, Schema.String),
  rpc(
    "agents.setNotes",
    {
      botId: BotId,
      groupId: Schema.optionalKey(GroupId),
      notes: Schema.String.check(Schema.isMaxLength(MAX_NOTES_LENGTH)),
    },
    Schema.Void,
  ),
  /** A Bot's automations, the owner's and the ones it made itself. Owner only. */
  rpc("automations.list", { botId: BotId }, Schema.Array(Automation)),
  /** Creates (`id` null) or replaces one. Owner only. Invalid past MAX_AUTOMATIONS_PER_BOT, or a target the Bot isn't in. */
  rpc("automations.save", { botId: BotId, id: Schema.NullOr(AutomationId), draft: AutomationDraft }, Automation),
  rpc("automations.delete", { id: AutomationId }, Schema.Void),
  /** Fires it now, whatever its trigger (the "Run now" / "Test" button). Owner only. */
  rpc(
    "automations.runNow",
    { id: AutomationId, sample: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(4000))) },
    AutomationRun,
  ),
  /** Its runs, newest first, at most 50 a page; `before` is the last `startedAt`. */
  rpc(
    "automations.runs",
    { id: AutomationId, before: Schema.optionalKey(Schema.NullOr(Millis)) },
    Schema.Array(AutomationRun),
  ),
  /** A new secret URL for a webhook trigger; the old one stops working. */
  rpc("automations.rotateWebhook", { id: AutomationId }, Automation),
  /** Every automation in a Group's rooms, across Bots, for its admins (Group settings → Automations). */
  rpc("automations.inGroup", { groupId: GroupId }, Schema.Array(Automation)),
  /** The Bot's activity area: running, upcoming, recent runs and team runs. Owner only. */
  rpc("agents.activity", { botId: BotId }, AgentActivity),
  /** Bots this Bot may hand work to, with their roles (its roster). Owner only. */
  rpc("agents.roster", { botId: BotId }, Schema.Array(RosterEntry)),

  // Bot templates and the gallery (specs/bot-model/SPEC.md §3, §4)
  /**
   * The gallery, 30 a page: Nawah's own, this server's listed ones and the public community ones. `query` looks in the
   * name, description and author. `cursor` is the last page's `next`, with the other keys unchanged.
   */
  rpc(
    "templates.list",
    {
      tab: TemplateTab,
      query: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(100))),
      category: Schema.optionalKey(TemplateCategory),
      /** Left out: "stars". */
      sort: Schema.optionalKey(TemplateSort),
      cursor: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(20))),
    },
    TemplatePage,
  ),
  /** One template, whole. NotFound once it is unpublished or gone. A `file` can't be asked for again: import it. */
  rpc("templates.get", { ref: TemplateRef }, TemplatePreview),
  /**
   * `owner/repo`, a repository's URL or one of a folder in it, read at the newest commit of its default branch. Another
   * branch is Invalid: GitHub answers for a fork's commits under the original's name.
   */
  rpc(
    "templates.resolveGithub",
    { link: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)) },
    GithubTemplates,
  ),
  /** A template from a downloaded file (`text`: a package's JSON, a nawah-bot.json or a Grok-style YAML), or its folder's files. */
  rpc(
    "templates.import",
    {
      text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(MAX_TEMPLATE_TEXT))),
      files: Schema.optionalKey(ImportFiles),
    },
    ImportedTemplate,
  ),
  /** My Bot as it would be shared, with what the scan finds. `forPublic`: for a public repository, which needs a licence. */
  rpc(
    "templates.draft",
    { botId: BotId, edits: Schema.optionalKey(TemplateEdits), forPublic: Schema.optionalKey(Schema.Boolean) },
    TemplateDraft,
  ),
  /**
   * Shares my Bot on this server, or adds a version to what it was shared as. `digest` is the draft's with the same
   * `edits`: Conflict when the Bot or a skill changed since. Invalid while the scan has an error. `listed`: in the
   * gallery of this server; if not, only whoever has the link sees it.
   */
  rpc(
    "templates.publish",
    { botId: BotId, edits: Schema.optionalKey(TemplateEdits), digest: TemplateDigest, listed: Schema.Boolean },
    SharedTemplate,
  ),
  /** Takes back a template I shared, every version. Bots made from it keep working. */
  rpc("templates.unpublish", { id: TemplateId }, Schema.Void),
  /**
   * A server admin (`NAWAH_ADMINS`) takes a template out of this server's gallery, or lets it back in. The link still
   * works. It holds for the Bot it was shared from and for the same content in another Bot of that author. `author`: it
   * holds for everything the author shares, now and later.
   */
  rpc(
    "templates.unlist",
    { id: TemplateId, unlisted: Schema.Boolean, author: Schema.optionalKey(Schema.Boolean) },
    Schema.Void,
  ),
  /** The newer version of the template my Bot was made from, and what is different; null when there is none. */
  rpc("templates.updateFor", { botId: BotId }, Schema.NullOr(TemplateUpdate)),
  /** Takes the named parts of the version `templates.updateFor` showed; everything else stays. New automations are paused. */
  rpc("templates.applyUpdate", ApplyTemplateUpdate, Bot),

  // team runs
  /** The run in a Thread, null when none ran there. Members of the conversation. */
  rpc("teamRuns.get", { conversationId: ConversationId, rootMessageId: MessageId }, Schema.NullOr(TeamRun)),
  /** Stops every Bot in the run. The starter, any Bot's owner in it, or a room admin. */
  rpc("teamRuns.stop", { runId: TeamRunId }, TeamRun),
  /** A run stopped at a limit goes on for another `maxSteps`. The starter only. */
  rpc("teamRuns.continue", { runId: TeamRunId }, TeamRun),

  // connections and outside people
  /** A Group's Connections. Members see them without `address`; admins (ManageGroup) get it. */
  rpc("connections.list", { groupId: GroupId }, Schema.Array(Connection)),
  /** Creates (`id` null) or changes one. ManageGroup. */
  rpc("connections.save", { groupId: GroupId, id: Schema.NullOr(ConnectionId), draft: ConnectionDraft }, Connection),
  rpc("connections.delete", { id: ConnectionId }, Schema.Void),
  /**
   * A new key for the Connection's inbound URLs (webhook, email): the old address stops working at once. ManageGroup.
   * Invalid for kinds without a keyed URL (Telegram, web chat).
   */
  rpc("connections.rotateKey", { id: ConnectionId }, Connection),
  /** Outside people who wrote in through a room's Connections. Members of the room. */
  rpc("connections.contacts", { roomId: RoomId }, Schema.Array(OutsideContact)),
  /** Sets who handles a Thread: a Bot, a person (me: "Take over"), or nobody. Members who may send there. */
  rpc(
    "threads.setOwner",
    { conversationId: ConversationId, rootMessageId: MessageId, owner: Schema.NullOr(MemberId) },
    Message,
  ),
)

export class NawahRpcs extends RpcGroup.make(
  // me and people
  rpc("me.get", {}, PersonWithStatus),
  /**
   * `dndUntil`: when the server ends Do not disturb; null: it stays until I end it. Left out (older apps): an end already
   * set stays while `dnd` stays on. Means nothing without `dnd`.
   */
  rpc(
    "me.setStatus",
    {
      custom: Schema.NullOr(CustomStatus),
      dnd: Schema.Boolean,
      dndUntil: Schema.optionalKey(Schema.NullOr(Millis)),
    },
    Status,
  ),
  /** null removes it. Invalid when the server has no photo bucket (S3_*). Pushes PersonChanged. */
  rpc("me.setPhoto", { photo: Schema.NullOr(Photo) }, Person),
  /** A person's photo: any signed-in person. A Bot's: its owner and people who share a conversation with it. NotFound without one. */
  rpc("accounts.photo", { memberId: MemberId }, Photo),
  rpc("me.heartbeat", { clientId: ClientId, idle: Schema.Boolean }, Schema.Void),
  /** Name and, when given, @handle (unique across people and Bots: Conflict when taken). Pushes PersonChanged. */
  rpc("me.update", { displayName: DisplayName, handle: Schema.optionalKey(Handle) }, Person),
  /** Invalid when `current` is wrong. Signs out every other session of mine. */
  rpc("me.changePassword", { current: Password, next: Password }, Schema.Void),
  rpc("me.sessions", {}, Schema.Array(SessionInfo)),
  /** Only my own sessions (NotFound otherwise). Revoking the current one signs this client out. */
  rpc("me.revokeSession", { sessionId: SessionId }, Schema.Void),
  rpc("me.revokeOtherSessions", {}, Schema.Void),
  /**
   * By handle or name. My Contacts come first (and are found by their own name for them too). Someone whose "Who can
   * find me" excludes me is left out, unless I have them in my Contacts and type their exact handle. People who
   * blocked me are left out.
   */
  rpc(
    "people.search",
    { query: Schema.String.check(Schema.isMinLength(2)), limit: Limit },
    Schema.Array(PersonWithStatus),
  ),

  // contacts (one-way: adding someone doesn't tell them and doesn't add me to theirs)
  /** My Contacts by the name I see them under, optionally narrowed by `query` (name or handle). Each has `person.contact` set. */
  rpc(
    "contacts.list",
    {
      query: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(60))),
      offset: Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: MAX_CONTACTS })),
      limit: Limit,
    },
    Schema.Array(PersonWithStatus),
  ),
  /** Adds someone (again is fine: a given `name` replaces the old one). Invalid for myself, NotFound for an unknown person or one who blocked me. If they use a "My contacts" rule of mine, their app hears what they may now see of me. */
  rpc("contacts.add", { personId: PersonId, name: Schema.optionalKey(Schema.NullOr(ContactName)) }, PersonWithStatus),
  rpc("contacts.remove", { personId: PersonId }, Schema.Void),
  /** NotFound when they aren't in my Contacts; null clears my name for them. */
  rpc("contacts.rename", { personId: PersonId, name: Schema.NullOr(ContactName) }, PersonWithStatus),

  // privacy and blocking
  rpc("privacy.get", {}, PrivacySettings),
  /** Replaces one rule (the lists lose duplicates, myself, and people in `deny` from `allow`). Invalid for an unknown person in a list. Returns all my settings. */
  rpc("privacy.set", { key: PrivacyKey, rule: PrivacyRule }, PrivacySettings),
  /** Off: my reads show to no one and I see no one's reads (their checks stay "delivered"). Unread counts don't change. */
  rpc("privacy.setReadReceipts", { on: Schema.Boolean }, PrivacySettings),
  /** The people I blocked, newest first. */
  rpc(
    "blocks.list",
    { offset: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)), limit: Limit },
    Schema.Array(PersonWithStatus),
  ),
  /** Idempotent. Invalid for myself. */
  rpc("blocks.add", { personId: PersonId }, Schema.Void),
  rpc("blocks.remove", { personId: PersonId }, Schema.Void),

  // home
  rpc("home.list", {}, Schema.Array(HomeRow)),

  // folders, pins and mute (after Telegram's chat folders). Each change pushes FoldersChanged to my sessions.
  rpc("folders.get", {}, FolderState),
  /** Added at the end of the bar. Invalid past MAX_FOLDERS, or for a chat I can't see. */
  rpc("folders.create", { draft: FolderDraft }, Folder),
  /** Replaces the folder. NotFound when it isn't mine. */
  rpc("folders.update", { id: FolderId, draft: FolderDraft }, Folder),
  /** Its chats stay in All chats. */
  rpc("folders.delete", { id: FolderId }, Schema.Void),
  /** Every folder of mine, once each, in the new order. */
  rpc("folders.reorder", { ids: Schema.Array(FolderId).check(Schema.isMaxLength(MAX_FOLDERS)) }, Schema.Void),
  /** "Add to folder" / "Remove from folder": adds to `include` (and drops it from `exclude`), or the other way, and unpins it there on removal. */
  rpc("folders.setChat", { id: FolderId, chat: ChatRef, member: Schema.Boolean }, Folder),
  /** Pins on top (or unpins) in a folder, or in All chats when `folderId` is null. Invalid past the limit (MAX_PINNED in All chats). */
  rpc("folders.pin", { folderId: Schema.NullOr(FolderId), chat: ChatRef, pinned: Schema.Boolean }, FolderState),
  /** The pinned chats of a folder (or All chats), all of them, in the new order. */
  rpc("folders.reorderPins", { folderId: Schema.NullOr(FolderId), chats: Schema.Array(ChatRef) }, FolderState),
  /**
   * Mutes a chat, a whole Group, one Room or one thread for me until `until` (MUTE_FOREVER for Forever), or unmutes it
   * (null). What still gets through is `muteExceptions`: a Room's and its threads' are the Group's. A muted thread's
   * replies stay quiet, except those also sent to the Room. Pushes HomeRowUpserted (a Room: its Group's row), or
   * ThreadSubscribed for a thread. An older server answers Invalid for a Room and can't read a thread.
   */
  rpc("chats.mute", { chat: MuteRef, until: Schema.NullOr(Millis) }, Schema.Void),

  // stickers (specs/stickers/SPEC.md)
  rpc("stickers.library", {}, StickerLibrary),
  /**
   * Says that my library may have changed (by me, by a pack's owner, in a Group of mine): ask `stickers.library` again.
   * Carries nothing, and changes close together come as one. A stream of its own, not a LiveEvent: clients from before
   * stickers can't read an event they don't know, and never ask for this.
   */
  Rpc.make("stickers.changes", { success: Schema.Literal("changed"), error: ApiError, stream: true }),
  /**
   * One pack, for its sheet: mine, a Group's I'm in, or any "link" pack. Forbidden for someone else's "private" pack
   * (the sheet then shows only the sticker I tapped). NotFound when it was deleted.
   */
  rpc("stickers.pack", { id: StickerPackId }, StickerPack),
  /** A new empty pack, mine (`groupId` null, Invalid past MAX_PACKS) or a Group's (needs ManageStickers). */
  rpc(
    "stickers.createPack",
    { name: StickerPackName, share: StickerPackShare, groupId: Schema.NullOr(GroupId) },
    StickerPack,
  ),
  /** Renames it or changes who can add it. Forbidden unless I can edit it. */
  rpc("stickers.updatePack", { id: StickerPackId, name: StickerPackName, share: StickerPackShare }, StickerPack),
  /** Gone for everyone who added it. Stickers already sent keep showing (their files stay). */
  rpc("stickers.deletePack", { id: StickerPackId }, Schema.Void),
  /** Adds someone's pack to my library (`added` true; Invalid past MAX_PACKS, Forbidden for a "private" pack) or removes it. */
  rpc("stickers.addPack", { id: StickerPackId, added: Schema.Boolean }, StickerLibrary),
  /** Every pack in my library's `packs`, once each, in the new order. */
  rpc(
    "stickers.reorderPacks",
    { ids: Schema.Array(StickerPackId).check(Schema.isMaxLength(MAX_PACKS)) },
    StickerLibrary,
  ),
  /**
   * A new sticker at the end of a pack I can edit, from a file I uploaded (`POST /api/media`). Invalid for a type not
   * in STICKER_TYPES, a file past MAX_STICKER_BYTES, a sound past MAX_STICKER_SOUND_MS, or a full pack.
   */
  rpc("stickers.add", { packId: StickerPackId, mediaId: MediaId, draft: StickerDraft }, Sticker),
  rpc("stickers.update", { id: StickerId, draft: StickerDraft }, Sticker),
  rpc("stickers.remove", { id: StickerId }, Schema.Void),
  /** Every sticker of the pack, once each, in the new order. */
  rpc(
    "stickers.reorder",
    { packId: StickerPackId, ids: Schema.Array(StickerId).check(Schema.isMaxLength(MAX_PACK_STICKERS)) },
    StickerPack,
  ),
  /**
   * "Add to my pack": copies a sticker I can see (in a message, a pack sheet or my library) into packs I can edit. A
   * copy, so it stays when the original pack is deleted. Invalid when a pack is full.
   */
  rpc(
    "stickers.copy",
    { stickerId: StickerId, packIds: Schema.Array(StickerPackId).check(Schema.isMinLength(1), Schema.isMaxLength(10)) },
    StickerCopies,
  ),
  /** "Save sticker" (or un-save): a single sticker in my Saved stickers. Invalid past MAX_SAVED_STICKERS. */
  rpc("stickers.save", { stickerId: StickerId, saved: Schema.Boolean }, StickerLibrary),

  // status rules (specs/status-rules/SPEC.md). Each change pushes StatusRulesChanged to my sessions.
  rpc("statusRules.get", {}, StatusRulesState),
  /** Creates (`id` null, added at the end) or replaces a group. Invalid past the limits or for a place that isn't mine. */
  rpc("statusRules.saveGroup", { id: Schema.NullOr(StatusRuleGroupId), draft: StatusRuleGroupDraft }, StatusRulesState),
  rpc("statusRules.deleteGroup", { id: StatusRuleGroupId }, StatusRulesState),
  /** Every group of mine, once each, in the new priority order. */
  rpc(
    "statusRules.reorder",
    { ids: Schema.Array(StatusRuleGroupId).check(Schema.isMaxLength(MAX_RULE_GROUPS)) },
    StatusRulesState,
  ),
  /** Pauses the rules until a time (PAUSE_FOREVER until I resume), or resumes them (null). My status stays as it is. */
  rpc("statusRules.pause", { until: Schema.NullOr(Millis) }, StatusRulesState),
  /** The IANA zone my rules run in (sent by my devices when it differs). */
  rpc("statusRules.setTimeZone", { timeZone: Schema.String.check(Schema.isMaxLength(64)) }, Schema.Void),
  /** Creates (`id` null) or renames a place. The pin never comes here: it stays on the phone. */
  rpc("statusRules.savePlace", { id: Schema.NullOr(PlaceId), draft: PlaceDraft }, Place),
  /** Rules that use it are turned off. */
  rpc("statusRules.deletePlace", { id: PlaceId }, StatusRulesState),
  /** A phone saw me arrive at or leave a place. Only this is sent, never coordinates. */
  rpc(
    "statusRules.placeEvent",
    {
      placeId: PlaceId,
      kind: PlaceEventKind,
      at: Millis,
      deviceId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
    },
    Schema.Void,
  ),

  // groups
  /** `memberIds` join at once (the old group chat case); the creator is the owner. Those who don't accept being added come back in `skipped`. */
  rpc(
    "groups.create",
    { name: GroupName, firstRoomName: RoomName, memberIds: Schema.Array(PersonId).check(Schema.isMaxLength(49)) },
    Schema.Struct({
      group: Group,
      room: Room,
      /** People left out of `memberIds` because their "Who can add me to Groups" excludes me (or they blocked me): "Couldn't add N people. Send them an invite link." */
      skipped: Schema.Array(PersonId).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
    }),
  ),
  /** Owner or admin. Pushes GroupChanged. */
  rpc("groups.update", { groupId: GroupId, name: GroupName }, Group),
  /** Owner or admin; null removes it. Invalid when the server has no photo bucket (S3_*). Pushes GroupChanged. */
  rpc("groups.setPhoto", { groupId: GroupId, photo: Schema.NullOr(GroupPhoto) }, Group),
  /** Members only. Where joins and other notices show, and who sees who removed someone. */
  rpc("groups.systemMessages", { groupId: GroupId }, SystemMessageSettings),
  /** Needs ManageGroup. `joinRoomId` is a room of the Group, or null to turn join notices off. */
  rpc(
    "groups.setSystemMessages",
    { groupId: GroupId, joinRoomId: Schema.NullOr(RoomId), showRemover: RemoverShown },
    SystemMessageSettings,
  ),
  /** Members only. NotFound when the Group has no photo. */
  rpc("groups.photo", { groupId: GroupId }, GroupPhoto),
  rpc(
    "groups.get",
    { groupId: GroupId },
    Schema.Struct({
      group: Group,
      sections: Schema.Array(Section),
      rooms: Schema.Array(RoomWithUnread),
      members: Schema.Array(GroupMember),
      me: GroupMember,
      /** What I may do in the Group itself. For each room, see `RoomWithUnread.myPermissions`. */
      myPermissions: MyPermissions,
      /** Channels linked into the Group (📢 rooms). Older servers send no key. */
      channelLinks: Schema.Array(ChannelLink).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
    }),
  ),
  rpc("groups.members", { groupId: GroupId }, ConversationMembers),
  rpc("groups.createSection", { groupId: GroupId, name: SectionName }, Section),
  /** Owner or admin. Pushes GroupChanged. */
  rpc("groups.updateSection", { sectionId: SectionId, name: SectionName }, Section),
  /** Owner or admin. Its rooms stay, with no section. Pushes GroupChanged. */
  rpc("groups.deleteSection", { sectionId: SectionId }, Schema.Void),
  rpc(
    "groups.createRoom",
    {
      groupId: GroupId,
      name: RoomName,
      sectionId: Schema.NullOr(SectionId),
      topic: Schema.NullOr(RoomTopic),
      /** Optional, so apps from before icons still create rooms (no icon). */
      icon: Schema.optionalKey(Schema.NullOr(RoomIcon)),
      /** Only these see the room (and anyone with `Administrator`); needs `ManageRooms`. Left out: everyone in the Group. */
      private: Schema.optionalKey(Schema.NullOr(PrivateRoom)),
      /** Left out (older apps): `chat`. Never changes after. */
      kind: Schema.optionalKey(RoomKind),
    },
    Room,
  ),
  rpc(
    "groups.updateRoom",
    /** A missing `icon` keeps the room's icon (apps from before icons); null removes it. */
    {
      roomId: RoomId,
      name: RoomName,
      topic: Schema.NullOr(RoomTopic),
      icon: Schema.optionalKey(Schema.NullOr(RoomIcon)),
      /**
       * A forum room's whole tag list, in order; left out keeps it. A tag with a null id is new (the server makes
       * its id); a tag left out is removed from the room's Posts too. Invalid on other kinds.
       */
      tags: Schema.optionalKey(
        Schema.Array(Schema.Struct({ id: Schema.NullOr(Schema.String), name: RoomTagName })).check(
          Schema.isMaxLength(MAX_ROOM_TAGS),
        ),
      ),
    },
    Room,
  ),
  rpc("groups.moveRoom", { roomId: RoomId, sectionId: Schema.NullOr(SectionId), position: Schema.Number }, Room),
  /** Owner or admin; its messages go too. Invalid for the Group's last room. Pushes GroupChanged. */
  rpc("groups.deleteRoom", { roomId: RoomId }, Schema.Void),
  rpc(
    "groups.createInvite",
    {
      groupId: GroupId,
      expiresInMs: Schema.Number.check(Schema.isBetween({ minimum: 60_000, maximum: 30 * 86_400_000 })),
      maxUses: Schema.NullOr(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0))),
    },
    Invite,
  ),
  rpc("groups.previewInvite", { code: Schema.String }, InvitePreview),
  rpc("groups.join", { code: Schema.String }, Group),
  rpc("groups.addBot", { groupId: GroupId, botId: BotId }, GroupMember),
  rpc("groups.removeMember", { groupId: GroupId, memberId: MemberId }, Schema.Void),
  rpc("groups.leave", { groupId: GroupId }, Schema.Void),
  /**
   * Removes the member and refuses their invites from now on (Forbidden "You're banned from this Group"). Needs
   * `BanMembers`, and the target's top role must be below mine; the owner can't be banned. Pushes MemberChanged.
   */
  rpc("groups.ban", { groupId: GroupId, memberId: MemberId, reason: Schema.NullOr(BanReason) }, Schema.Void),
  /** Needs `BanMembers`. NotFound when they aren't banned. */
  rpc("groups.unban", { groupId: GroupId, memberId: MemberId }, Schema.Void),
  /** The Group's bans, newest first (needs `BanMembers`). `before` is the last `createdAt` of the previous page. */
  rpc("groups.bans", { groupId: GroupId, before: Schema.NullOr(Schema.Number), limit: Limit }, Schema.Array(GroupBan)),
  /** Owner only; to a person in the Group. I become a regular member (my roles stay). Pushes GroupChanged. */
  rpc("groups.transferOwnership", { groupId: GroupId, personId: PersonId }, Group),
  /**
   * Adds people at once. Needs `CreateInvites`. The rule of `groups.create`: whoever doesn't let me add them comes back
   * in `skipped`, and so does a banned person, or one who left by themselves (an invite link brings them back). Pushes MemberChanged and posts an `added` notice for each.
   */
  rpc(
    "groups.addPeople",
    {
      groupId: GroupId,
      personIds: Schema.Array(PersonId).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_ADD_PEOPLE)),
    },
    AddedPeople,
  ),
  /** The links that still work: all of them with `ManageGroup`, my own with `CreateInvites`. */
  rpc("groups.invites", { groupId: GroupId, after: Schema.NullOr(InviteCursor), limit: Limit }, InviteList),
  /** At once, for good. The same rights as `groups.invites`; NotFound for a link I can't see there. */
  rpc("groups.stopInvite", { groupId: GroupId, code: Schema.String }, Schema.Void),
  /**
   * Owner only; never a workspace's Group. It is gone for everyone at once (HomeRowRemoved), and its owner can bring it
   * back for DELETED_GROUP_MS.
   */
  rpc("groups.delete", { groupId: GroupId }, DeletedGroup),
  /** The Groups I deleted and can still bring back, the last deleted first. */
  rpc("groups.deleted", {}, Schema.Array(DeletedGroup)),
  /** Owner only. Everyone who was in it is again, with their roles and read marks. NotFound once its time is over. */
  rpc("groups.restore", { groupId: GroupId }, Group),
  /** Members only. `query` looks in names and handles, and in my own names for my Contacts; "" is everyone. */
  rpc(
    "groups.memberPage",
    {
      groupId: GroupId,
      query: Schema.String.check(Schema.isMaxLength(100)),
      after: Schema.NullOr(MemberCursor),
      limit: Limit,
    },
    MemberPage,
  ),

  // roles and overwrites (Discord-style; see SPEC permissions §A)
  /** Every role of the Group, `@everyone` first, then by position. Members only. */
  rpc("roles.list", { groupId: GroupId }, Schema.Array(Role)),
  /** Needs `ManageRoles`. Lands at position 1 (just above `@everyone`); it may hold only flags I hold. */
  rpc(
    "roles.create",
    {
      groupId: GroupId,
      name: RoleName,
      color: Schema.NullOr(RoleColor),
      permissions: PermissionSet,
      mentionable: Schema.Boolean,
      hoist: Schema.Boolean,
    },
    Role,
  ),
  /**
   * Needs `ManageRoles`, and the role strictly below my top role (the owner: any). A field left out stays.
   * `@everyone` can't be renamed; I may only add flags I hold. Pushes GroupChanged to everyone.
   */
  rpc(
    "roles.update",
    {
      roleId: RoleId,
      name: Schema.optionalKey(RoleName),
      color: Schema.optionalKey(Schema.NullOr(RoleColor)),
      permissions: Schema.optionalKey(PermissionSet),
      mentionable: Schema.optionalKey(Schema.Boolean),
      hoist: Schema.optionalKey(Schema.Boolean),
    },
    Role,
  ),
  /** Needs `ManageRoles`; a role strictly below my top role; not `@everyone`. Its members lose it. */
  rpc("roles.delete", { roleId: RoleId }, Schema.Void),
  /**
   * Puts the role at `position` (1 or more, below my top role); the roles in between shift. Answers every role of
   * the Group again. Not `@everyone`.
   */
  rpc(
    "roles.move",
    {
      roleId: RoleId,
      position: Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: MAX_ROLES })),
    },
    Schema.Array(Role),
  ),
  /** Needs `ManageRoles` (and `ManageBots` for a Bot); a role below my top role holding only flags I hold. Pushes MemberChanged. */
  rpc("roles.assign", { groupId: GroupId, memberId: MemberId, roleId: RoleId }, GroupMember),
  rpc("roles.unassign", { groupId: GroupId, memberId: MemberId, roleId: RoleId }, GroupMember),
  /** A Section's or room's overwrites (needs `ManageRoles`). */
  rpc("overwrites.get", { scope: OverwriteScope }, Schema.Array(Overwrite)),
  /**
   * Sets `allow` and `deny` (room flags only) for one target; both empty removes the overwrite. Needs `ManageRoles`; I
   * may only allow flags I hold, and a role or member target must be below my top role. Answers the scope's overwrites.
   */
  rpc(
    "overwrites.set",
    { scope: OverwriteScope, target: OverwriteTarget, allow: PermissionSet, deny: PermissionSet },
    Schema.Array(Overwrite),
  ),

  // channels (Telegram channels with native comments, topics and Group links; see channel.ts)
  /** Any account. The creator is the owner. A public channel needs a free handle (people, Bots and channels share them). */
  rpc(
    "channels.create",
    {
      name: ChannelName,
      handle: Schema.NullOr(ChannelHandle),
      about: Schema.NullOr(ChannelAbout),
      visibility: ChannelVisibility,
    },
    ChannelRow,
  ),
  /** Admins. Invalid when public without a handle. Pushes ChannelUpserted to everyone who can read it. */
  rpc(
    "channels.update",
    {
      channelId: ChannelId,
      name: ChannelName,
      handle: Schema.NullOr(ChannelHandle),
      about: Schema.NullOr(ChannelAbout),
      visibility: ChannelVisibility,
      signPosts: Schema.Boolean,
      comments: Schema.Boolean,
    },
    Channel,
  ),
  /** Admins; null removes it. */
  rpc("channels.setPhoto", { channelId: ChannelId, photo: Schema.NullOr(Photo) }, Channel),
  /** Anyone who can read the channel. NotFound without a photo. */
  rpc("channels.photo", { channelId: ChannelId }, Photo),
  /** The owner only. Removes its links, posts and comments. */
  rpc("channels.delete", { channelId: ChannelId }, Schema.Void),
  /** Admins. Replaces the topic list (ids kept for renamed topics). A removed topic leaves its posts without one. */
  rpc(
    "channels.setTopics",
    { channelId: ChannelId, topics: Schema.Array(ChannelTopic).check(Schema.isMaxLength(MAX_CHANNEL_TOPICS)) },
    Channel,
  ),
  /** Admins: move a post to another topic, or to none. Comments stay. Pushes MessageUpserted. */
  rpc("channels.setPostTopic", { messageId: MessageId, topicId: Schema.NullOr(Schema.String) }, Message),
  /** Every channel I subscribe to, for Chats and the Feed. */
  rpc("channels.mine", {}, Schema.Array(ChannelRow)),
  /** One channel I can read: subscribed, public, or linked into a Group of mine. */
  rpc("channels.get", { channelId: ChannelId }, ChannelRow),
  /** A public channel by @handle (no leading @). NotFound for a private one. */
  rpc("channels.resolve", { handle: ChannelHandle }, ChannelPreview),
  /** A channel by invite code; works for private channels too. */
  rpc("channels.previewInvite", { code: Schema.String }, ChannelPreview),
  /**
   * Subscribe: a public channel by id, or any channel by invite code. Joining again updates `showIn` and `topics`.
   * Pushes ChannelUpserted to my sessions.
   */
  rpc(
    "channels.join",
    {
      channelId: Schema.NullOr(ChannelId),
      code: Schema.NullOr(Schema.String),
      showIn: ChannelShowIn,
      topics: ChannelMembership.fields.topics,
    },
    ChannelRow,
  ),
  /** The owner can't leave (delete the channel or hand it over first). */
  rpc("channels.leave", { channelId: ChannelId }, Schema.Void),
  /** Where it shows and which topics I follow. */
  rpc(
    "channels.setMembership",
    { channelId: ChannelId, showIn: ChannelShowIn, topics: ChannelMembership.fields.topics },
    ChannelRow,
  ),
  /** null unmutes. Muted channels never notify and their unread count is grey. */
  rpc("channels.mute", { channelId: ChannelId, until: Schema.NullOr(Millis) }, Schema.Void),
  /** Admins. The channel's one invite code, made on first call. */
  rpc("channels.inviteCode", { channelId: ChannelId }, Schema.String),
  /** Admins. A new code; the old one stops working. */
  rpc("channels.resetInvite", { channelId: ChannelId }, Schema.String),
  /** Admins only: subscribers never see each other. Admins first, then newest. */
  rpc(
    "channels.subscribers",
    { channelId: ChannelId, before: Schema.NullOr(Millis), limit: Limit },
    Schema.Array(ChannelSubscriber),
  ),
  /** The owner: make a subscriber an admin, or an admin a subscriber. */
  rpc(
    "channels.setRole",
    { channelId: ChannelId, memberId: MemberId, role: Schema.Literals(["admin", "subscriber"]) },
    Schema.Void,
  ),
  /** The owner adds one of their own Bots as an admin: it posts and answers in comments when @mentioned. */
  rpc("channels.addBot", { channelId: ChannelId, botId: BotId }, Schema.Void),
  /** Admins remove a subscriber (the owner also removes admins). */
  rpc("channels.remove", { channelId: ChannelId, memberId: MemberId }, Schema.Void),
  /**
   * Show the channel as a 📢 room in a Group. Needs ManageRooms in the Group; a private channel also needs a channel
   * admin. Linking again updates the section and topics. Pushes GroupChanged.
   */
  rpc(
    "channels.link",
    {
      channelId: ChannelId,
      groupId: GroupId,
      sectionId: Schema.NullOr(SectionId),
      topicIds: ChannelLink.fields.topicIds,
    },
    ChannelLink,
  ),
  /** ManageRooms in the Group, or a channel admin. */
  rpc("channels.unlink", { channelId: ChannelId, groupId: GroupId }, Schema.Void),
  /** Admins: the Groups this channel is linked into. */
  rpc(
    "channels.links",
    { channelId: ChannelId },
    Schema.Array(Schema.Struct({ groupId: GroupId, groupName: GroupName, topicIds: ChannelLink.fields.topicIds })),
  ),

  // feed
  /**
   * Posts for the Feed, newest first: from my channels set to Feed or Both, in topics I follow. Narrowed to one
   * folder's channels, or to one channel (then every topic, and set-to-Chats channels too).
   */
  rpc(
    "feed.posts",
    {
      folderId: Schema.NullOr(FolderId),
      channelId: Schema.NullOr(ChannelId),
      before: Schema.NullOr(FeedCursor),
      limit: Limit,
    },
    Schema.Array(Message),
  ),
  /** The posts I saved, last saved first. */
  rpc("feed.saved", { before: Schema.NullOr(SavedCursor), limit: Limit }, Schema.Array(SavedPost)),
  /** The ids of every post in `feed.saved`, last saved first: which posts show as saved. */
  rpc("feed.savedIds", {}, Schema.Array(MessageId)),
  /** Saves or unsaves a channel post I can read (unsaving always works). NotFound for anything else. */
  rpc("feed.setSaved", { messageId: MessageId, saved: Schema.Boolean }, Schema.Void),
  rpc("feed.prefs", {}, FeedPrefs),
  rpc("feed.setPrefs", { prefs: FeedPrefs }, FeedPrefs),

  // conversations
  rpc(
    "conversations.get",
    { conversationId: ConversationId },
    Schema.Struct({
      conversation: Conversation,
      members: ConversationMembers,
      lastReadSeq: Schema.Number,
      /** Every other member's marks (capped like members), for the checks on my messages. */
      receipts: Schema.Array(Receipt),
    }),
  ),
  /**
   * A new Chat with someone who doesn't have me in their Contacts and shares no Group with me that they made or joined themselves is a request
   * (`Conversation.request`): they see it with my first message. Forbidden "<name> doesn't accept new Chats" when their
   * "Who can message me" excludes me (a Chat that exists stays open), and when either of us blocked the other.
   */
  rpc("chats.open", { personId: PersonId }, Conversation),
  rpc("conversations.markRead", { conversationId: ConversationId, seq: Seq }, Schema.Void),
  /**
   * My app has these conversations' messages up to `seq`: sent, batched, as live messages
   * arrive and when a conversation loads. Marks only move forward.
   */
  rpc(
    "conversations.markDelivered",
    {
      marks: Schema.Array(Schema.Struct({ conversationId: ConversationId, seq: Seq })).check(Schema.isMaxLength(100)),
    },
    Schema.Void,
  ),
  /** My app is up to date with every conversation I'm in (after bootstrap): one call, every room included. */
  rpc("conversations.markAllDelivered", {}, Schema.Void),
  /** I'm writing in the main flow, or in the thread `threadRootId` (absent or null: the main flow). */
  rpc(
    "conversations.typing",
    { conversationId: ConversationId, threadRootId: Schema.optionalKey(Schema.NullOr(MessageId)) },
    Schema.Void,
  ),

  // messages and threads
  rpc("messages.list", { conversationId: ConversationId, beforeSeq: BeforeSeq, limit: Limit }, Schema.Array(Message)),
  /** Messages in one conversation whose text has `query` (any case), thread replies too, newest first. */
  rpc(
    "messages.search",
    {
      conversationId: ConversationId,
      query: Schema.String.check(Schema.isMinLength(2), Schema.isMaxLength(100)),
      limit: Limit,
    },
    Schema.Array(Message),
  ),
  rpc(
    "messages.send",
    {
      conversationId: ConversationId,
      /** The text, or the caption of `content` (then it may be ""). Invalid when both are empty. */
      body: MessageCaption,
      /** Media, location, contact, poll or to-do list. Optional for older clients. */
      content: Schema.optionalKey(Schema.NullOr(NewContent)),
      /** Idempotency key; a resend with the same key returns the first message. */
      clientId: Schema.String.check(Schema.isMinLength(8), Schema.isMaxLength(64)),
      threadRootId: Schema.NullOr(MessageId),
      alsoSentToRoom: Schema.Boolean,
      /** Quotes this message; it must be in the same conversation and flow, and not deleted. Optional for older clients. */
      replyToId: Schema.optionalKey(Schema.NullOr(MessageId)),
      /**
       * Required for a root message in a forum room (a new Post), Invalid anywhere else. Tag ids must be the
       * room's. The root becomes a thread with this title, listed by `threads.inConversation` at once.
       */
      post: Schema.optionalKey(Schema.NullOr(NewPost)),
      /** A channel post's topic (one of the channel's topic ids); Invalid anywhere else. Optional for older clients. */
      topicId: Schema.optionalKey(Schema.NullOr(Schema.String)),
      /**
       * The link to preview, one of the body's (Invalid otherwise); null previews none (the composer's ×). Absent: the
       * body's first link. The preview fills in once the page is fetched (MessageUpserted), at once when it is cached.
       */
      linkPreview: Schema.optionalKey(LinkChoice),
      /**
       * "internal": a note only the room's members see, never sent through a Connection. Only in a room with a
       * Connection, Invalid elsewhere. Absent: "all". Optional for older clients.
       */
      visibility: Schema.optionalKey(MessageVisibility),
      /**
       * Stickers inside the body, each over its sticker's `tags[0]`; not overlapping. One covering the whole body sends
       * it big. Any sticker the sender can see works. Optional for older clients.
       */
      stickers: Schema.optionalKey(Schema.Array(StickerSpan).check(Schema.isMaxLength(MAX_MESSAGE_STICKERS))),
    },
    Message,
  ),
  /** Edits the text, or a content message's caption (then "" is allowed). The content itself never changes. */
  rpc(
    "messages.edit",
    {
      messageId: MessageId,
      body: MessageCaption,
      /**
       * As in `messages.send`; clients that know stickers always send it, `[]` for none. Absent (an older client): the
       * stickers whose emoji is surely still in the new text stay (`keepStickers`).
       */
      stickers: Schema.optionalKey(Schema.Array(StickerSpan).check(Schema.isMaxLength(MAX_MESSAGE_STICKERS))),
    },
    Message,
  ),
  /**
   * The composer's preview of a link as I type (fetched by the server, kept a day): null when the page has nothing
   * to show or can't be fetched. RateLimited past 60 a minute.
   */
  rpc("links.preview", { url: LinkUrl }, Schema.NullOr(LinkPreview)),
  /** Takes a sent message's link preview away for everyone (Telegram's "Remove preview"): its author only. */
  rpc("messages.removeLinkPreview", { messageId: MessageId }, Message),
  /** A ticket for `GET /api/media/:id?ticket=`, valid for this session until `expiresAt` (1 h); fetch a new one before then. */
  rpc("media.ticket", {}, MediaTicket),
  /**
   * Sets my votes in a poll: [] takes them back, more than one only in a `multiple` poll. Any participant who can see
   * the message; Invalid once it is closed or for an unknown option. Pushes MessageUpserted.
   */
  rpc(
    "polls.vote",
    { messageId: MessageId, optionIds: Schema.Array(LocalId).check(Schema.isMaxLength(MAX_POLL_OPTIONS)) },
    Message,
  ),
  /** Stops a poll for good: its author only. Pushes MessageUpserted. */
  rpc("polls.close", { messageId: MessageId }, Message),
  /** Marks a to-do item done or not: the author, or any participant when `othersCanMark`. Pushes MessageUpserted. */
  rpc("todos.mark", { messageId: MessageId, itemId: LocalId, done: Schema.Boolean }, Message),
  rpc("messages.delete", { messageId: MessageId }, Schema.Void),
  /**
   * Copies messages into another conversation's main flow, in the given order (Telegram's Forward). The caller must
   * be a participant of every source and of the target; each message must be undeleted text or a finished Bot reply.
   * `hideSender` false labels each copy "Forwarded from <author>" (an already forwarded message keeps its first
   * author); true sends plain copies. A copy mentions no one, and the call counts once against the send rate limit.
   * Returns the copies in order.
   */
  rpc(
    "messages.forward",
    {
      messageIds: Schema.Array(MessageId).check(Schema.isMinLength(1), Schema.isMaxLength(100)),
      toConversationId: ConversationId,
      hideSender: Schema.Boolean,
      /** Idempotency key; a resend with the same key returns the first copies. */
      clientId: Schema.String.check(Schema.isMinLength(8), Schema.isMaxLength(64)),
    },
    Schema.Array(Message),
  ),
  /** Who has my message and since when; the author only (others get Forbidden). */
  rpc("messages.receipts", { messageId: MessageId }, Schema.Array(MessageReceipt)),
  /** With `stickerId`, a sticker reaction (`emoji` is then its fallback, `tags[0]`); the sticker counts as one kind. */
  rpc(
    "messages.react",
    { messageId: MessageId, emoji: Emoji, on: Schema.Boolean, stickerId: Schema.optionalKey(Schema.NullOr(StickerId)) },
    Message,
  ),
  /**
   * Pins (`pinned`) or unpins a message in its own flow. `forEveryone` false pins it for me only, in a 1:1 Chat only
   * (Invalid elsewhere). A pin for everyone posts a "pinned" Group notice in that flow; with `notify`, in a room, each
   * other member who can see it also gets an Inbox item (kind "mention", `pin` true). Unpinning posts nothing. Forbidden without the right
   * (see PinnedMessage); Invalid for a message that can't be pinned or past MAX_PINS. Pinning a pinned message again,
   * or unpinning one that isn't, does nothing. Returns the flow's pins as `messages.pinned`; a shared change also pushes MessageUpserted of the message (its `pinnedAt`).
   */
  rpc(
    "messages.pin",
    {
      messageId: MessageId,
      pinned: Schema.Boolean,
      forEveryone: Schema.Boolean,
      notify: Schema.Boolean,
    },
    Schema.Array(PinnedMessage),
  ),
  /** A flow's pins I can see (shared and my own), newest pin first. Participants only. */
  rpc(
    "messages.pinned",
    { conversationId: ConversationId, threadRootId: Schema.NullOr(MessageId) },
    Schema.Array(PinnedMessage),
  ),
  /**
   * Unpins every pin in a flow that I may remove: all shared ones when I have the right to pin there, and my own
   * "for me only" ones. Pushes MessageUpserted for each message that stopped being pinned for everyone.
   */
  rpc("messages.unpinAll", { conversationId: ConversationId, threadRootId: Schema.NullOr(MessageId) }, Schema.Void),
  rpc(
    "threads.list",
    { rootMessageId: MessageId, beforeSeq: BeforeSeq, limit: Limit },
    /** `subscribed`: I joined the thread. `mutedUntil`: I muted it until then. */
    Schema.Struct({
      root: Message,
      replies: Schema.Array(Message),
      subscribed: Schema.Boolean,
      mutedUntil: MutedUntil,
    }),
  ),
  /** Any member of the conversation; null clears the name. Pushes MessageUpserted of the root. */
  rpc("threads.rename", { rootMessageId: MessageId, title: Schema.NullOr(ThreadTitle) }, Message),
  /** A forum Post's tags (its room's tag ids). Its author or ManageThreads. Pushes MessageUpserted of the root. */
  rpc("threads.setTags", { rootMessageId: MessageId, tagIds: NewPost.fields.tagIds }, Message),
  /**
   * A conversation's threads, newest reply first: open ones, or closed ones when `closed`; only the ones I follow
   * when `subscribed`. Members only. `before` is the last thread of the previous page.
   */
  rpc(
    "threads.inConversation",
    {
      conversationId: ConversationId,
      closed: Schema.Boolean,
      subscribed: Schema.Boolean,
      before: Schema.NullOr(ThreadCursor),
      limit: Limit,
    },
    Schema.Array(ThreadSummary),
  ),
  /** The thread's starter or a Group owner/admin. Pushes MessageUpserted of the root. */
  rpc("threads.close", { rootMessageId: MessageId }, Message),
  rpc("threads.reopen", { rootMessageId: MessageId }, Message),
  /** Removes every reply and the thread's name; the root stays a plain message. Starter or Group owner/admin. Pushes ThreadDeleted. */
  rpc("threads.delete", { rootMessageId: MessageId }, Schema.Void),
  /** I read the thread up to its newest reply. */
  rpc("threads.markRead", { rootMessageId: MessageId }, Schema.Void),
  /** I follow (`on`) or stop following the thread. Members only. Pushes ThreadSubscribed to my sessions. */
  rpc("threads.subscribe", { rootMessageId: MessageId, on: Schema.Boolean }, Schema.Void),

  // inbox
  rpc("inbox.list", { beforeCreatedAt: Schema.NullOr(Schema.Number), limit: Limit }, Schema.Array(InboxItem)),
  rpc("inbox.markRead", { ids: Schema.Array(InboxItemId) }, Schema.Void),

  // connectors
  rpc("connectors.list", {}, Schema.Array(Connector)),
  rpc("connectors.createLink", {}, ConnectorLink),
  rpc("connectors.revoke", { connectorId: ConnectorId }, Schema.Void),
  rpc("connectors.projects", { connectorId: ConnectorId }, Schema.Array(T3Project)),
  /** The models the machine's T3 offers, with each provider's permission modes. Owner only. */
  rpc("connectors.models", { connectorId: ConnectorId }, Schema.Array(T3Model)),

  // bots
  rpc("bots.list", {}, Schema.Array(BotWithStatus)),
  rpc(
    "bots.create",
    {
      connectorId: ConnectorId,
      /** null: the Bot's own folder, on a computer with `CAPABILITY_BOT_RECIPES`. */
      t3ProjectId: Schema.NullOr(T3ProjectId),
      handle: Handle,
      displayName: DisplayName,
      replyIn: ReplyIn,
      /** Left out: "threads" on create, unchanged on update. */
      chatMode: Schema.optionalKey(ChatMode),
      /** Left out: "off" on create, unchanged on update. */
      guestAccess: Schema.optionalKey(GuestAccess),
      /** Left out: "" on create, or the template's. */
      soul: Schema.optionalKey(Soul),
      instructions: Schema.optionalKey(Instructions),
      runtimeMode: RuntimeMode,
      model: Schema.NullOr(ModelSelection),
      /** Its character. Left out: none, or the template's photo. Invalid when it can't be drawn. */
      avatar: Schema.optionalKey(Schema.NullOr(BotAvatar)),
      /** Left out: "everywhere". "group" needs `homeGroupId` and `AddBots` there; the Bot joins it as it is made. */
      kind: Schema.optionalKey(BotKind),
      homeGroupId: Schema.optionalKey(Schema.NullOr(GroupId)),
      /**
       * Makes it from the template that was shown: its soul, instructions, skills and photo, and its automations, paused.
       * Leave `soul` and `instructions` out then; the rest stays mine to choose, `chatMode` too. Invalid when the content
       * isn't `digest` any more, and with a project when the template has skills.
       */
      template: Schema.optionalKey(NewBotTemplate),
    },
    Bot,
  ),
  /** Owner only. Invalid for guest mode or a wider `chatAccess` on a Bot whose kind has none. A patch: a field left out is unchanged, so send only what changed. */
  rpc(
    "bots.update",
    {
      botId: BotId,
      displayName: Schema.optionalKey(DisplayName),
      replyIn: Schema.optionalKey(ReplyIn),
      chatMode: Schema.optionalKey(ChatMode),
      guestAccess: Schema.optionalKey(GuestAccess),
      useAccess: Schema.optionalKey(UseAccess),
      chatAccess: Schema.optionalKey(ChatAccess),
      levelCaps: Schema.optionalKey(LevelCaps),
      paused: Schema.optionalKey(Schema.Boolean),
      /** Off shows its T3 threads in its owner's T3 again, old ones too, once the computer is on. */
      hideInT3: Schema.optionalKey(Schema.Boolean),
      /** Changing the soul or the instructions raises `recipeVersion`. */
      soul: Schema.optionalKey(Soul),
      instructions: Schema.optionalKey(Instructions),
      runtimeMode: Schema.optionalKey(RuntimeMode),
      model: Schema.optionalKey(Schema.NullOr(ModelSelection)),
      /** null: back to its photo, or the Bot icon. Invalid when it can't be drawn. */
      avatar: Schema.optionalKey(Schema.NullOr(BotAvatar)),
    },
    Bot,
  ),
  /**
   * Bots I may @mention as a guest in this conversation (not its members; guest access lets me), whose handle
   * or name starts with `query` (may be empty), at most `limit` (≤ 20). For the mention picker. Members only.
   */
  rpc(
    "bots.guests",
    {
      conversationId: ConversationId,
      query: Schema.String,
      limit: Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 20 })),
    },
    Schema.Array(BotWithStatus),
  ),
  /**
   * The Bot's T3 skills, for the composer's `$` picker: the owner, or anyone who may use it (`BotAccess`). Empty while
   * its computer is offline or too old to list them.
   */
  rpc("bots.skills", { botId: BotId }, Schema.Array(BotSkill)),
  /** Owner only; null removes it. A new photo takes the avatar's place. Invalid when the server has no photo bucket (S3_*). */
  rpc("bots.setPhoto", { botId: BotId, photo: Schema.NullOr(Photo) }, Bot),
  rpc("bots.delete", { botId: BotId }, Schema.Void),
  /** Owner, or anyone `chatAccess` lets in with a level of at least `user` (Forbidden otherwise). */
  rpc("bots.openChat", { botId: BotId }, Conversation),
  /**
   * @deprecated Runners are gone (specs/bot-model/SPEC.md §1). Older apps still call these three: there is never a
   * runner, and setting one is Invalid.
   */
  rpc("bots.myRunner", { botId: BotId }, Schema.NullOr(BotRunner)),
  /** @deprecated */
  rpc(
    "bots.setRunner",
    {
      botId: BotId,
      connectorId: ConnectorId,
      projectId: Schema.NullOr(T3ProjectId),
      model: Schema.NullOr(ModelSelection),
      runtimeMode: RuntimeMode,
    },
    BotRunner,
  ),
  /** @deprecated */
  rpc("bots.removeRunner", { botId: BotId }, Schema.Void),
  /** Owner only: the people and Groups with a grant on the Bot, by subject name. */
  /** At most 100 a page, oldest first; the next page names the last row's `createdAt` and `subjectId`. Both are optional: an older client gets the first page. */
  rpc(
    "bots.grants",
    {
      botId: BotId,
      afterCreatedAt: Schema.optionalKey(Schema.NullOr(Schema.Number)),
      afterSubjectId: Schema.optionalKey(Schema.NullOr(Schema.String)),
    },
    Schema.Array(BotGrant),
  ),
  /** Owner only: gives (or changes) a person's or Group's level. NotFound for an unknown subject; Invalid for the owner. */
  rpc(
    "bots.setGrant",
    { botId: BotId, subjectKind: GrantSubjectKind, subjectId: Schema.String, level: GrantLevel },
    BotGrant,
  ),
  /** Owner only. */
  rpc("bots.removeGrant", { botId: BotId, subjectKind: GrantSubjectKind, subjectId: Schema.String }, Schema.Void),
  /** Owner only: the open requests to use my Bots, newest first (those older than 24 h are expired first). */
  /** At most 100 a page; `before` is the last `createdAt` of the previous page (optional: an older client gets the first page). */
  rpc("bots.requests", { before: Schema.optionalKey(Schema.NullOr(Schema.Number)) }, Schema.Array(BotRequest)),
  /** Owner only. "once" runs that turn, "always" also adds a `user` grant, "decline" ends it. Conflict when already answered or expired. */
  rpc("bots.answerRequest", { requestId: BotRequestId, answer: RequestAnswer }, BotRequest),
  /** Owner only: turns other people started on the Bot, newest first; `before` is the last `startedAt` of the previous page. */
  rpc(
    "bots.activity",
    { botId: BotId, before: Schema.NullOr(Schema.Number), limit: Limit },
    Schema.Array(BotActivityItem),
  ),
  rpc("bots.stop", { botId: BotId, turnId: TurnId }, Schema.Void),
  /**
   * A "single" bot-chat starts over: the next turn gets a new T3 thread, and a "New conversation" divider
   * (a system message, ref "new-conversation") goes in the flow. Owner only; Invalid while a turn waits or runs there.
   */
  rpc("bots.newConversation", { conversationId: ConversationId }, Schema.Void),

  // approvals
  rpc("approvals.get", { approvalId: ApprovalId }, Approval),
  /** At most 100 a page, newest first; `before` is the last `createdAt` of the previous page (optional: an older client gets the first page). */
  rpc("approvals.pending", { before: Schema.optionalKey(Schema.NullOr(Schema.Number)) }, Schema.Array(Approval)),
  rpc("approvals.decide", { approvalId: ApprovalId, decision: ApprovalDecision }, Approval),
  /** Answers a question approval. Owner only; every answer must name a question, and a choice must be one of its options unless it allows free text. */
  rpc("approvals.answer", { approvalId: ApprovalId, answers: Answers }, Approval),
  rpc("approvals.rules", { botId: BotId }, Schema.Array(ApprovalRule)),
  rpc("approvals.removeRule", { ruleId: ApprovalRuleId }, Schema.Void),

  // stories
  /** Every active story I may see, in rings (mine first), plus my story settings. */
  rpc("stories.feed", {}, StoryFeed),
  /**
   * Posts a story. A person's story needs `audience`; a Group story (`groupId`) needs ManageGroup there and
   * ignores `audience` (every member sees it). The media must be my own upload, an image or a video ≤ 60 s.
   * Invalid past MAX_ACTIVE_STORIES.
   */
  rpc(
    "stories.post",
    {
      content: NewStoryContent,
      caption: Schema.String.check(Schema.isMaxLength(STORY_CAPTION_MAX)),
      audience: Schema.NullOr(StoryAudience),
      groupId: Schema.NullOr(GroupId),
      hours: StoryHours,
      keepOnProfile: Schema.Boolean,
      allowSaving: Schema.Boolean,
    },
    Story,
  ),
  /** The poster, or for a Group story an admin with ManageGroup. */
  rpc("stories.delete", { storyId: StoryId }, Schema.Void),
  /** Keep on profile (or stop): poster or Group admin. */
  rpc("stories.keep", { storyId: StoryId, keep: Schema.Boolean }, Story),
  /** Marks it seen; idempotent. */
  rpc("stories.view", { storyId: StoryId }, Schema.Void),
  /**
   * Reacts (null takes it back). A person's story: also posts a message in our 1:1 Chat quoting it, like a reply.
   * Returns the story as I see it now.
   */
  rpc("stories.react", { storyId: StoryId, emoji: Schema.NullOr(Emoji) }, Story),
  /**
   * A reply: a message in my 1:1 Chat with the story's poster (opened if needed), with `story` set. Same
   * idempotency as `messages.send`. NotFound when the story expired or I can't see it.
   */
  rpc(
    "stories.reply",
    {
      storyId: StoryId,
      body: MessageBody,
      clientId: Schema.String.check(Schema.isMinLength(8), Schema.isMaxLength(64)),
    },
    Message,
  ),
  /** Who opened it, newest first, with reactions. Poster or Group admin only. */
  rpc(
    "stories.viewers",
    { storyId: StoryId, offset: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)), limit: Limit },
    Schema.Array(StoryViewer),
  ),
  /** An owner's kept stories (expired, kept on profile) that I may see, newest first. */
  rpc(
    "stories.profile",
    { owner: StoryOwner, offset: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)), limit: Limit },
    Schema.Array(Story),
  ),
  /** My own expired stories (the archive), newest first: those of the last 30 days, and the kept ones. */
  rpc(
    "stories.archive",
    { offset: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)), limit: Limit },
    Schema.Array(Story),
  ),
  /** "Turn off stories". */
  rpc("stories.setEnabled", { enabled: Schema.Boolean }, StorySettings),
  /** Replaces my Close friends list (duplicates and myself dropped). */
  rpc(
    "stories.setCloseFriends",
    { personIds: Schema.Array(PersonId).check(Schema.isMaxLength(MAX_CLOSE_FRIENDS)) },
    StorySettings,
  ),
  /** "Hide stories" from one owner, or show them again. */
  rpc("stories.hide", { owner: StoryOwner, hidden: Schema.Boolean }, StorySettings),

  // live
  Rpc.make("events.subscribe", { success: LiveEvent, error: ApiError, stream: true }),
) {}

// ---- HTTP auth (outside RPC, so the socket can be authenticated) ----------

/** The six digits an email carries. */
export const EmailCode = Schema.String.check(Schema.isPattern(/^\d{6}$/))
export const EmailCodePurpose = Schema.Literals(["sign-up", "reset"])
export type EmailCodePurpose = typeof EmailCodePurpose.Type
const InviteCodeInput = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))
const SetupCode = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** `POST /api/auth/sign-up` */
export const SignUpRequest = Schema.Struct({
  email: Email,
  password: Password,
  /** Any case (stored lowercase); left out, the server picks one from the name or email. */
  handle: Schema.optionalKey(Handle),
  displayName: DisplayName,
  /** A Group invite: makes the account and joins its Group at once. */
  inviteCode: Schema.optionalKey(InviteCodeInput),
  /** Proves the email (`POST /api/auth/email-code`, purpose `sign-up`): needed to come in by an allowed domain. */
  emailCode: Schema.optionalKey(EmailCode),
  /** The server's setup code: this account becomes the server owner. Only while `ServerInfo.needsSetup`. */
  setupCode: Schema.optionalKey(SetupCode),
})
/** `POST /api/auth/sign-in`. A workspace refuses someone outside its Group; `inviteCode` lets them (back) in. */
export const SignInRequest = Schema.Struct({
  email: Email,
  password: Password,
  inviteCode: Schema.optionalKey(InviteCodeInput),
  setupCode: Schema.optionalKey(SetupCode),
})
/** `POST /api/auth/email-code` → always 204, whether or not the address has an account. Invalid when the server sends no email. */
export const EmailCodeRequest = Schema.Struct({ email: Email, purpose: EmailCodePurpose })
/** `POST /api/auth/reset-password` → SessionResponse; signs out every other session. */
export const ResetPasswordRequest = Schema.Struct({ email: Email, code: EmailCode, password: Password })
/** Both return a session token; the client sends it as `Authorization: Bearer`. */
export const SessionResponse = Schema.Struct({ token: Schema.String, person: Person, expiresAt: Schema.Number })
/** `POST /api/auth/ws-ticket` (Bearer) → one-use ticket valid 60 s for `/rpc?ticket=`. */
export const TicketResponse = Schema.Struct({ ticket: Schema.String })
/** `POST /api/auth/sign-out` (Bearer) → 204. */
