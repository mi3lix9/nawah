import {
  ReportStatus,
  AgentActivity,
  Automation,
  AutomationRun,
  Connection,
  OutsideContact,
  RosterEntry,
  TeamRun,
  Approval,
  ApprovalRule,
  BotActivityItem,
  BotGrant,
  BotRequest,
  type Bot,
  BotGroupPlace,
  BotStatus,
  BotWithStatus,
  ChannelLink,
  ChannelRow,
  Connector,
  Consent,
  Conversation,
  ConversationMembers,
  CustomStatus,
  DEFAULT_FEED_PREFS,
  DEFAULT_PRIVACY,
  EMPTY_FOLDERS,
  EMPTY_STATUS_RULES,
  FeedPrefs,
  FolderState,
  StatusRulesState,
  StickerLibrary,
  Group,
  GroupSummaries,
  MySummaries,
  NowLine,
  PrivateMessage,
  SummariesRule,
  GroupBan,
  GroupBot,
  GroupMember,
  HomeRow,
  MyPermissions,
  InboxItem,
  Overwrite,
  LastSeen,
  ConversationId,
  Message,
  MessageId,
  MyServer,
  OPEN_MY_SERVER,
  ServerInfo,
  PersonWithStatus,
  PinnedMessage,
  Presence,
  PrivacySettings,
  Receipt,
  Role,
  RoomWithUnread,
  Section,
  StoryFeed,
  T3Model,
  T3Project,
  TodoItem,
  TurnStep,
  UNKNOWN_SERVER,
} from "@nawah/contracts"
import { Effect, Schema } from "effect"
import type { Call, ClientFailure } from "./NawahClient.ts"

/** A Group as the rooms sidebar shows it. */
export const GroupView = Schema.Struct({
  group: Group,
  sections: Schema.Array(Section),
  rooms: Schema.Array(RoomWithUnread),
  /** The first `MEMBER_CAP` who joined: who isn't here may still be in the Group. See `memberOf` and `isCapped`. */
  members: Schema.Array(GroupMember),
  /** Set once someone joined or left live, when the number of `members` no longer tells. */
  capped: Schema.optionalKey(Schema.Boolean),
  me: GroupMember,
  /** What I may do in the Group; see `can` and `myGroupPermissions`. */
  myPermissions: MyPermissions,
  /** Channels linked into the Group, shown with its rooms (📢). */
  channelLinks: Schema.Array(ChannelLink),
})
export type GroupView = typeof GroupView.Type

export const ConversationView = Schema.Struct({
  conversation: Conversation,
  members: ConversationMembers,
  lastReadSeq: Schema.Number,
  /** Every other member's delivered and read marks. */
  receipts: Schema.Array(Receipt),
})
export type ConversationView = typeof ConversationView.Type

export const PresenceRow = Schema.Struct({
  presence: Presence,
  dnd: Schema.Boolean,
  custom: Schema.NullOr(CustomStatus),
  /** As I may see it: exact, rounded, or null while they are online. */
  lastSeen: Schema.NullOr(LastSeen),
})
export type PresenceRow = typeof PresenceRow.Type

/** One flow's pins (a conversation's main flow, or a thread), as `messages.pinned` answered: newest pin first. */
export const PinFlow = Schema.Struct({
  conversationId: ConversationId,
  threadRootId: Schema.NullOr(MessageId),
  pins: Schema.Array(PinnedMessage),
})
export type PinFlow = typeof PinFlow.Type

/** Bot summaries (specs/bot-summaries/SPEC.md); see summaries.ts for the appliers and selectors. */
export const SummaryState = Schema.Struct({
  /**
   * What the server allows, from its own answer this session ("off" until then, and on an older server). Everything
   * else here is empty while it is off; `server.rules` may still be a guess or what was last known.
   */
  rule: SummariesRule,
  /** conversationId → its Now line, current or not (`nowLineOf` decides). */
  nowLines: Schema.Record(Schema.String, NowLine),
  /** conversationId → the messages only I see there, in timeline order. Present once loaded. */
  privateMessages: Schema.Record(Schema.String, Schema.Array(PrivateMessage)),
  /** botId → its summary settings in each Group, as far as I may read them. */
  groupSettings: Schema.Record(Schema.String, Schema.Array(GroupSummaries)),
  /** groupId → my own choices there; null: no Bot reads the Group. Present once loaded. */
  mine: Schema.Record(Schema.String, Schema.NullOr(MySummaries)),
  /** How often each area was said to have `Changed`: a screen that shows one loads it again when its number moves. */
  changes: Schema.Record(Schema.String, Schema.Number),
})
export type SummaryState = typeof SummaryState.Type

export const NO_SUMMARIES: SummaryState = {
  rule: "off",
  nowLines: {},
  privateMessages: {},
  groupSettings: {},
  mine: {},
  changes: {},
}

/** A Bot I ask privately in a conversation, and who runs it. */
export const AskedBot = Schema.Struct({
  conversationId: Schema.String,
  botId: Schema.String,
  botName: Schema.String,
  ownerId: Schema.String,
  ownerName: Schema.String,
})
export type AskedBot = typeof AskedBot.Type

/** A private question the server hasn't taken yet; `error`: why it couldn't. */
export const PendingAsk = Schema.Struct({
  /** Its `clientId`: sent again with the same one, the server answers the first message and asks nothing twice. */
  key: Schema.String,
  bot: AskedBot,
  text: Schema.String,
  error: Schema.NullOr(Schema.String),
  /** The failed follow-up it asks again. */
  replaces: Schema.NullOr(Schema.String),
})
export type PendingAsk = typeof PendingAsk.Type

/** Why a Bot can't be asked: another one (or none) reads here now, or follow-ups are off. */
export const AskProblem = Schema.Literals(["changed", "off"])
export type AskProblem = typeof AskProblem.Type

/** My private questions before they are private messages; see followUps.ts. Here so they end with the session. */
export const FollowUps = Schema.Struct({
  /** The message box asks this Bot (in that conversation only); null: it writes to the chat. */
  box: Schema.NullOr(AskedBot),
  /** The box closed by itself, until I dismiss the line that says why. */
  closed: Schema.NullOr(Schema.Struct({ bot: AskedBot, why: AskProblem })),
  /** conversationId → what I wrote there and didn't send. */
  drafts: Schema.Record(Schema.String, Schema.String),
  pending: Schema.Array(PendingAsk),
})
export type FollowUps = typeof FollowUps.Type

export const NO_FOLLOW_UPS: FollowUps = { box: null, closed: null, drafts: {}, pending: [] }

/** Everything the server told us, kept up to date by the live events reducer. */
export const Store = Schema.Struct({
  me: Schema.NullOr(PersonWithStatus),
  /** The server's rules and name (`GET /api/info`); `OPEN_RULES` until known and on an older server. */
  server: ServerInfo,
  /** What I may do on the server (`server.mine`). */
  myServer: MyServer,
  home: Schema.Array(HomeRow),
  groups: Schema.Record(Schema.String, GroupView),
  conversations: Schema.Record(Schema.String, ConversationView),
  /** Main flow per conversation, sorted by seq. Present only once loaded. */
  messages: Schema.Record(Schema.String, Schema.Array(Message)),
  /** A Thread's first message by its id, when it is older than what is loaded of its conversation. */
  roots: Schema.Record(Schema.String, Message),
  /** Replies per thread root, sorted by seq. Present only once loaded. */
  threads: Schema.Record(Schema.String, Schema.Array(Message)),
  /** `pinFlowKey` (a thread root id, or the conversation id for its main flow) → its pins. Present once loaded. */
  pins: Schema.Record(Schema.String, PinFlow),
  /** Thread roots per conversation (open, and closed once asked for), newest reply first. Present once loaded. */
  threadLists: Schema.Record(Schema.String, Schema.Array(Message)),
  /** Thread root → it has replies I haven't read. From `threads.inConversation`, then live replies. */
  threadUnread: Schema.Record(Schema.String, Schema.Boolean),
  /** Thread root → I follow it. Only followed threads show in the rooms sidebar and count as unread. */
  threadSubscribed: Schema.Record(Schema.String, Schema.Boolean),
  /** Thread root → I muted it until then. A time in the past is no mute. */
  threadMuted: Schema.Record(Schema.String, Schema.Number),
  /** Thread root → a Bot is working there, or waits on an approval; gone once its reply is final. From live events. */
  botThreads: Schema.Record(Schema.String, Schema.Literals(["working", "needs-you"])),
  approvals: Schema.Record(Schema.String, Approval),
  botStatus: Schema.Record(Schema.String, BotStatus),
  /** Steps per Bot reply message, from BotStep events. */
  steps: Schema.Record(Schema.String, Schema.Array(TurnStep)),
  /** The live to-do list per streaming Bot reply, from BotTodos; gone once the reply stops streaming. */
  todos: Schema.Record(Schema.String, Schema.Array(TodoItem)),
  presence: Schema.Record(Schema.String, PresenceRow),
  /** Where (a conversationId for its main flow, or a thread root id) → memberId → token of the latest Typing event. */
  typing: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Number)),
  inbox: Schema.Array(InboxItem),
  connectors: Schema.Array(Connector),
  bots: Schema.Array(BotWithStatus),
  /** What I answered about Bots and their AI companies (`consents.list`); null on a server that doesn't ask. */
  consents: Schema.NullOr(Schema.Array(Consent)),
  /** What reports mean for me here (`reports.status`, again on each `reports.changes`); null on a server without them. */
  reports: Schema.NullOr(ReportStatus),
  rules: Schema.Record(Schema.String, Schema.Array(ApprovalRule)),
  /** botId → the people and Groups with a level on my Bot (`loadGrants`). */
  botGrants: Schema.Record(Schema.String, Schema.Array(BotGrant)),
  /** Open requests to use my Bots, newest first. */
  botRequests: Schema.Array(BotRequest),
  /** botId → turns other people started on my Bot, newest first, as far as pages were loaded. */
  botActivity: Schema.Record(Schema.String, Schema.Array(BotActivityItem)),
  /** botId → its settings in each Group it is in (`loadPlaces`). */
  botPlaces: Schema.Record(Schema.String, Schema.Array(BotGroupPlace)),
  /** groupId → its Bots, for those who manage them (`loadGroupBots`). */
  groupBots: Schema.Record(Schema.String, Schema.Array(GroupBot)),
  projects: Schema.Record(Schema.String, Schema.Array(T3Project)),
  /** connectorId → the models its T3 offers. */
  models: Schema.Record(Schema.String, Schema.Array(T3Model)),
  /** groupId → its roles, `@everyone` first then by position. From `roles.list`, when the Roles tab opens. */
  roles: Schema.Record(Schema.String, Schema.Array(Role)),
  /** Group → members read a page at a time (`groups.memberPage`), by id: those `GroupView.members` leaves out. */
  pageMembers: Schema.Record(Schema.String, Schema.Record(Schema.String, GroupMember)),
  /** `overwriteKey(scope)` → the overwrites of that Section or room. From `overwrites.get`. */
  overwrites: Schema.Record(Schema.String, Schema.Array(Overwrite)),
  /** groupId → its bans, newest first, as many pages as were loaded. From `groups.bans`. */
  bans: Schema.Record(Schema.String, Schema.Array(GroupBan)),
  /** My Contacts as loaded so far (`contacts.list`), by the name I see them under. Each has `person.contact` set. */
  contacts: Schema.Array(PersonWithStatus),
  /** My privacy settings; the defaults until `privacy.get` answers. */
  privacy: PrivacySettings,
  /** The people I blocked, newest first (`blocks.list`). What each of them wrote is folded (`isFromBlocked`). */
  blocked: Schema.Array(PersonWithStatus),
  /** My chat folders and All-chats pins (`folders.get`, then FoldersChanged). */
  folders: FolderState,
  /** My status rules, places and the active rule (`statusRules.get`, then StatusRulesChanged). Only I see it. */
  statusRules: StatusRulesState,
  /** My Stickers tab (`stickers.library`, again on each `stickers.changes`); null until loaded or on an older server: stickers stay away. */
  stickers: Schema.NullOr(StickerLibrary),
  /** channelId → the channels I subscribe to (`channels.mine`, then ChannelUpserted/ChannelRemoved). */
  channels: Schema.Record(Schema.String, ChannelRow),
  /** Channels I read without subscribing (a public preview, a linked Group's), from `channels.get`. */
  channelPeeks: Schema.Record(Schema.String, ChannelRow),
  /** My Feed settings (`feed.prefs`, then FeedPrefsChanged). */
  feedPrefs: FeedPrefs,
  /** `feedKey(...)` → the Feed's posts there, newest first, as far as pages were loaded. */
  feed: Schema.Record(Schema.String, Schema.Array(Message)),
  /** Ids of the posts I saved, last saved first (`feed.savedIds`, then SavedPostChanged); null on an older server. */
  savedPosts: Schema.NullOr(Schema.Array(Schema.String)),
  /** Story rings and my story settings (`stories.feed`, then live events); null until loaded or from an older server. */
  stories: Schema.NullOr(StoryFeed),
  /** People known only from a Group's member list (`groups.members`): story owners and viewers I share no Chat with. */
  people: Schema.Record(Schema.String, PersonWithStatus),
  // ---- proactive Bots (specs/bot-platform/SPEC.md); see agents.ts for the appliers ----
  /** botId → its automations (`automations.list`, then AutomationUpserted/Removed). */
  automations: Schema.Record(Schema.String, Schema.Array(Automation)),
  /** automationId → its runs, newest first, as far as loaded (`automations.runs`, then AutomationRunUpserted). */
  automationRuns: Schema.Record(Schema.String, Schema.Array(AutomationRun)),
  /** groupId → every automation of its Bots (`automations.inGroup`), for Group settings. */
  groupAutomations: Schema.Record(Schema.String, Schema.Array(Automation)),
  /** botId → its activity area (`agents.activity`). */
  agentActivity: Schema.Record(Schema.String, AgentActivity),
  /** `notesKey` → a Bot's notes there: its id for its Bot Chat, with a Group's for that Group (`loadNotes`). */
  agentNotes: Schema.Record(Schema.String, Schema.String),
  /** botId → the Bots it may ask (`agents.roster`). */
  rosters: Schema.Record(Schema.String, Schema.Array(RosterEntry)),
  /** Thread root id → its team run (`teamRuns.get`, then TeamRunUpserted). */
  teamRuns: Schema.Record(Schema.String, TeamRun),
  /** groupId → its Connections (`connections.list`, then ConnectionUpserted/Removed). */
  connections: Schema.Record(Schema.String, Schema.Array(Connection)),
  /** roomId → outside people who wrote in (`connections.contacts`). */
  outsideContacts: Schema.Record(Schema.String, Schema.Array(OutsideContact)),
  summaries: SummaryState,
  followUps: FollowUps,
})
export type Store = typeof Store.Type

export const emptyStore: Store = {
  me: null,
  server: UNKNOWN_SERVER,
  myServer: OPEN_MY_SERVER,
  home: [],
  groups: {},
  conversations: {},
  messages: {},
  threads: {},
  roots: {},
  threadLists: {},
  pins: {},
  threadUnread: {},
  threadSubscribed: {},
  threadMuted: {},
  botThreads: {},
  approvals: {},
  botStatus: {},
  steps: {},
  todos: {},
  presence: {},
  typing: {},
  inbox: [],
  connectors: [],
  bots: [],
  consents: null,
  reports: null,
  rules: {},
  botGrants: {},
  botRequests: [],
  botActivity: {},
  botPlaces: {},
  groupBots: {},
  projects: {},
  models: {},
  roles: {},
  pageMembers: {},
  overwrites: {},
  bans: {},
  contacts: [],
  privacy: DEFAULT_PRIVACY,
  blocked: [],
  folders: EMPTY_FOLDERS,
  statusRules: EMPTY_STATUS_RULES,
  stickers: null,
  channels: {},
  channelPeeks: {},
  feedPrefs: DEFAULT_FEED_PREFS,
  feed: {},
  savedPosts: null,
  stories: null,
  people: {},
  automations: {},
  automationRuns: {},
  groupAutomations: {},
  agentActivity: {},
  agentNotes: {},
  rosters: {},
  teamRuns: {},
  connections: {},
  outsideContacts: {},
  summaries: NO_SUMMARIES,
  followUps: NO_FOLLOW_UPS,
}

/** Insert or replace by id, keeping seq order. Replacing keeps one copy, so a resend or a stream never duplicates. */
/** Whether `m` stands among a conversation's loaded messages. An older one alone before them would hide the pages between:
 *  older ones load from the first. */
export const joinsFlow = (flow: ReadonlyArray<Message>, m: Message) => flow.length === 0 || m.seq >= flow[0]!.seq

export const upsertMessage = (list: ReadonlyArray<Message>, message: Message): ReadonlyArray<Message> => {
  const at = list.findIndex((m) => m.id === message.id)
  if (at >= 0) return list.map((m, i) => (i === at ? message : m))
  const next = [...list, message]
  return next.sort((a, b) => a.seq - b.seq)
}

export const homeRowKey = (row: HomeRow): string =>
  row.type === "group" ? `g:${row.group.id}` : `c:${row.conversation.id}`

export const homeRowActivity = (row: HomeRow): number =>
  row.type === "group" ? row.lastActivityAt : (row.lastMessage?.createdAt ?? row.conversation.createdAt)

export const sortHome = (rows: ReadonlyArray<HomeRow>): ReadonlyArray<HomeRow> =>
  [...rows].sort((a, b) => homeRowActivity(b) - homeRowActivity(a))

export const upsertHomeRow = (rows: ReadonlyArray<HomeRow>, row: HomeRow): ReadonlyArray<HomeRow> =>
  sortHome([...rows.filter((r) => homeRowKey(r) !== homeRowKey(row)), row])

/** A Bot changed: every copy of it is replaced (my list, the chat list, members and guests of loaded conversations). */
export const withBotCopy = (store: Store, bot: Bot): Store => {
  const swap = (list: ReadonlyArray<BotWithStatus>): ReadonlyArray<BotWithStatus> =>
    list.some((b) => b.bot.id === bot.id) ? list.map((b) => (b.bot.id === bot.id ? { ...b, bot } : b)) : list
  return {
    ...store,
    bots: swap(store.bots),
    home: store.home.map((row) => {
      if (row.type !== "conversation") return row
      const bots = swap(row.members.bots)
      return bots === row.members.bots ? row : { ...row, members: { ...row.members, bots } }
    }),
    conversations: Object.fromEntries(
      Object.entries(store.conversations).map(([id, view]) => {
        const [bots, guests] = [swap(view.members.bots), swap(view.members.guests)]
        const same = bots === view.members.bots && guests === view.members.guests
        return [id, same ? view : { ...view, members: { ...view.members, bots, guests } }]
      }),
    ),
  }
}

/** The Group a room conversation belongs to, from loaded Groups. */
export const groupOfConversation = (
  store: Store,
  conversationId: string,
): { readonly view: GroupView; readonly room: RoomWithUnread } | null => {
  for (const view of Object.values(store.groups)) {
    const room = view.rooms.find((r) => r.room.conversationId === conversationId)
    if (room) return { view, room }
  }
  return null
}

const BLOCKS_PAGE = 100
/** Everyone I blocked: their messages are folded wherever they are, so the list has to be whole. */
const allBlocked = (
  call: Call,
  have: ReadonlyArray<PersonWithStatus> = [],
): Effect.Effect<ReadonlyArray<PersonWithStatus>, ClientFailure> =>
  Effect.flatMap(call("blocks.list", { offset: have.length, limit: BLOCKS_PAGE }), (page) =>
    page.length < BLOCKS_PAGE ? Effect.succeed([...have, ...page]) : allBlocked(call, [...have, ...page]),
  )

/**
 * `fallback` when the call fails, also on a server from before it: that one answers with a defect, not a typed error.
 * Any other defect is a bug and stays one; an interruption stays one too.
 */
export const orOlder =
  <B>(fallback: () => B) =>
  <A, E, R>(call: Effect.Effect<A, E, R>): Effect.Effect<A | B, never, R> =>
    call.pipe(
      Effect.catchDefect((defect) =>
        String(defect instanceof Error ? defect.message : defect).startsWith("Unknown request tag")
          ? Effect.sync(fallback)
          : Effect.die(defect),
      ),
      Effect.orElseSucceed(fallback),
    )

/** Everything the shell needs after sign-in and after every reconnect. */
export const bootstrap = (call: Call) =>
  Effect.all(
    {
      me: call("me.get", {}),
      // A server from before owner settings: everything allowed.
      myServer: call("server.mine", {}).pipe(orOlder(() => OPEN_MY_SERVER)),
      home: call("home.list", {}),
      approvals: call("approvals.pending", {}),
      inbox: call("inbox.list", { beforeCreatedAt: null, limit: 50 }),
      bots: call("bots.list", {}),
      connectors: call("connectors.list", {}),
      // A server from before consent asks nothing and refuses nothing.
      consents: call("consents.list", {}).pipe(orOlder((): ReadonlyArray<Consent> | null => null)),
      // A server from before reports: no Report button anywhere.
      reports: call("reports.status", {}).pipe(orOlder((): ReportStatus | null => null)),
      // A server from before Contacts has neither: the defaults stand, and the rest of the bootstrap still works.
      privacy: call("privacy.get", {}).pipe(orOlder(() => DEFAULT_PRIVACY)),
      blocked: allBlocked(call).pipe(orOlder(() => [])),
      // A server from before folders: none, quietly.
      folders: call("folders.get", {}).pipe(orOlder(() => EMPTY_FOLDERS)),
      // A server from before status rules: none, quietly.
      statusRules: call("statusRules.get", {}).pipe(orOlder(() => EMPTY_STATUS_RULES)),
      // A server from before stickers: null, and the Stickers tab stays away.
      stickers: call("stickers.library", {}).pipe(orOlder(() => null)),
      // A server from before channels: none, and the Feed tab stays hidden.
      channels: call("channels.mine", {}).pipe(orOlder((): ReadonlyArray<ChannelRow> => [])),
      feedPrefs: call("feed.prefs", {}).pipe(orOlder(() => DEFAULT_FEED_PREFS)),
      // A server from before saved posts: null, and Save stays away.
      savedPosts: call("feed.savedIds", {}).pipe(orOlder((): ReadonlyArray<string> | null => null)),
      // A server from before stories has no feed: the row and the rings stay away.
      stories: call("stories.feed", {}).pipe(orOlder(() => null)),
    },
    { concurrency: "unbounded" },
  )
export type Bootstrap = Effect.Success<ReturnType<typeof bootstrap>>

export const applyBootstrap = (s: Store, r: Bootstrap): Store => ({
  ...s,
  me: r.me,
  myServer: r.myServer,
  home: r.home,
  inbox: r.inbox,
  bots: r.bots,
  connectors: r.connectors,
  consents: r.consents,
  reports: r.reports,
  privacy: r.privacy,
  blocked: r.blocked,
  folders: r.folders,
  statusRules: r.statusRules,
  stickers: r.stickers,
  channels: Object.fromEntries(r.channels.map((row) => [row.channel.id, row])),
  feedPrefs: r.feedPrefs,
  savedPosts: r.savedPosts,
  stories: r.stories,
  approvals: { ...s.approvals, ...Object.fromEntries(r.approvals.map((a) => [a.id, a])) },
  botStatus: { ...s.botStatus, ...Object.fromEntries(r.bots.map((b) => [b.bot.id, b.status])) },
})
