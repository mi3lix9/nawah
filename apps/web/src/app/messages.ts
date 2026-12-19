import {
  Approval,
  ApprovalDecision,
  ApprovalRule,
  Bot,
  BotActivityItem,
  BotGrant,
  BotRequest,
  BotRunner,
  GrantLevel,
  GrantSubjectKind,
  RequestAnswer,
  BotWithStatus,
  Connector,
  ConnectorLink,
  ConversationMembers,
  Group,
  GroupBan,
  GroupMember,
  Overwrite,
  Role,
  GuestAccess,
  HomeRow,
  InboxItem,
  Invite,
  InvitePreview,
  LiveEvent,
  Message as ChatMessage,
  MessageReceipt,
  Person,
  PersonWithStatus,
  PrivacyBase,
  PrivacyKey,
  PrivacySettings,
  ReplyIn,
  Room,
  Section,
  SessionInfo,
  Status,
  T3Model,
  T3Project,
  ThreadSummary,
} from "@nawah/contracts"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { NawahTheme, Wallpaper } from "@nawah/ui/theme"
import { ATTACH_TABS, ConversationView, GroupView } from "@nawah/client"
import { AppRoute } from "./route.ts"
import { BotTab, ClearAfter, GroupTab, LocalePref, NewKind, Picked, Theme } from "./model.ts"

const Format = Schema.Literals(["bold", "italic", "strike", "code", "link", "bullet", "numbered", "quote", "codeblock"])

// Messages are facts, verb first in the past tense. Grouped by feature.

const AuthField = Schema.Literals(["email", "password", "handle", "displayName"])
const AuthMessages = {
  Restored: { person: Schema.NullOr(Person) },
  ChangedAuthField: { field: AuthField, value: Schema.String },
  BlurredAuthField: { field: AuthField },
  OpenedAuth: { stage: Schema.Literals(["welcome", "sign-in", "sign-up"]) },
  ClickedAuthBack: {},
  ToggledShowPassword: {},
  /** Welcome story: `by` is +1 (next) or -1 (previous). */
  /** `tap`: from a pointer, so a long hold's release is ignored. */
  MovedStory: { by: Schema.Number, tap: Schema.optional(Schema.Boolean) },
  SkippedStory: {},
  TickedStory: { delta: Schema.Number },
  /** `left`: released off the slide, so no click follows and the hold is forgotten. */
  HeldStory: { held: Schema.Boolean, left: Schema.optional(Schema.Boolean) },
  ToggledStoryPause: {},
  ChangedReducedMotion: { still: Schema.Boolean },
  /** Sign in, sign-up Next, or Create account. */
  SubmittedAuth: {},
  SignedIn: { person: Person },
  /** The celebration after sign-up ran out, or was clicked or dismissed with Escape. */
  EndedCelebration: {},
  FailedAuth: { reason: Schema.String, field: Schema.optionalKey(AuthField) },
  ClickedSignOut: {},
  SignedOut: {},
}

const ShellMessages = {
  ChangedRoute: { route: AppRoute },
  ChangedViewport: { mobile: Schema.Boolean },
  ResizedWindow: { width: Schema.Number },
  Connected: {},
  Disconnected: {},
  /** Every 25 s while connected (SPEC §8.3). */
  TickedHeartbeat: {},
  /** A pointer, key or focus input on the page. */
  Interacted: {},
  EndedSession: {},
  ReceivedEvent: { event: LiveEvent },
  Bootstrapped: {
    me: PersonWithStatus,
    home: Schema.Array(HomeRow),
    approvals: Schema.Array(Approval),
    inbox: Schema.Array(InboxItem),
    bots: Schema.Array(BotWithStatus),
    connectors: Schema.Array(Connector),
    privacy: PrivacySettings,
    blocked: Schema.Array(PersonWithStatus),
  },
  ChangedListFilter: { value: Schema.String },
  ToggledListKindMenu: {},
  OpenedRowMenu: { id: Schema.String },
  ClosedRowMenu: {},
  /** On the phone: a swipe from the start edge, iOS's back. */
  SwipedBack: {},
  ClickedMarkRead: { conversationId: Schema.String },
  ClickedCopyLink: { href: Schema.String },
  PickedListKind: { kind: Schema.Literals(["all", "unread", "mentions", "people", "groups", "bots"]) },
  ToggledListPinned: {},
  StartedListDrag: {},
  DraggedListEdge: { width: Schema.Number },
  EndedListDrag: {},
  StartedThreadDrag: { x: Schema.Number },
  DraggedThreadEdge: { x: Schema.Number },
  /** Arrow keys on the thread panel's edge: grow or shrink by `by` pixels. */
  NudgedThreadEdge: { by: Schema.Number },
  EndedThreadDrag: {},
  PressedEscape: {},
  /** `busy` names the in-flight action that failed, so it can be tried again. */
  Failed: { reason: Schema.String, busy: Schema.optionalKey(Schema.String) },
  FailedLoad: { id: Schema.String },
  ClearedToast: { id: Schema.Number },
  ClickedDismissToast: {},
  Ignored: {},
  Navigated: {},
}

const GroupMessages = {
  LoadedGroup: { view: GroupView },
  ToggledSection: { sectionId: Schema.String },
  ClickedAddMembers: { groupId: Schema.String },
  CreatedInvite: { invite: Invite },
  ClickedAddRoom: { groupId: Schema.String },
  ChangedRoomField: { field: Schema.Literals(["name", "sectionId", "icon"]), value: Schema.String },
  ClickedRoomSettings: { roomId: Schema.String },
  ChangedRoomSetting: { field: Schema.Literals(["name", "topic", "icon", "sectionId"]), value: Schema.String },
  SubmittedRoomSettings: {},
  ClickedSectionSettings: { groupId: Schema.String, sectionId: Schema.NullOr(Schema.String) },
  ChangedSectionName: { value: Schema.String },
  SubmittedSection: {},
  ClickedDeleteSection: {},
  /** From the sidebar's Section menu; its rooms stay, so no confirm. */
  PickedDeleteSection: { groupId: Schema.String, sectionId: Schema.String },
  ClickedDeleteRoom: { roomId: Schema.String },
  ConfirmedDeleteRoom: {},
  DeletedRoom: { groupId: Schema.String, roomId: Schema.String },
  /** A room or section was saved: back to Group settings. */
  SavedGroupLayout: { groupId: Schema.String, busy: Schema.String },
  SubmittedRoom: {},
  CreatedRoom: { room: Room },
  ClickedAddBotTo: { groupId: Schema.String, botId: Schema.String },
  AddedBot: { name: Schema.String },
  ClickedGroupSettings: { groupId: Schema.String },
  LoadedMembers: { groupId: Schema.String, members: ConversationMembers },
  ChangedGroupName: { value: Schema.String },
  SubmittedGroupName: {},
  PickedGroupPhoto: { files: Schema.Array(Schema.instanceOf(File)) },
  ClickedRemovePhoto: {},
  /** `focus`: an arrow key picked it, so the tab takes focus too. */
  SelectedGroupTab: { tab: GroupTab, focus: Schema.Boolean },
  ChangedMemberSearch: { value: Schema.String },
  /** The Group photo menu's View: the photo full size. */
  ClickedViewGroupPhoto: { groupId: Schema.String },
  SavedGroup: { group: Group },
  FailedGroupSettings: { reason: Schema.String },
  /** Inline Group name edit in the Group settings header. */
  ClickedRenameGroup: {},
  CancelledGroupRename: {},
  /** Rooms tab: a new Section, a room's … menu, edit and move. */
  ClickedAddSection: {},
  ChangedNewSection: { value: Schema.String },
  SubmittedNewSection: {},
  CancelledSection: {},
  SavedSection: { section: Section },
  ToggledRoomMenu: { roomId: Schema.NullOr(Schema.String) },
  ClickedEditRoom: { roomId: Schema.String },
  ChangedRoomEdit: { field: Schema.Literals(["name", "topic"]), value: Schema.String },
  SubmittedRoomEdit: {},
  CancelledRoomEdit: {},
  ClickedMoveRoom: { roomId: Schema.String, sectionId: Schema.NullOr(Schema.String), position: Schema.Number },
  SavedRoom: { room: Room },
  LoadedPhoto: { key: Schema.String, url: Schema.String },
  ClickedLeave: { groupId: Schema.String },
  LeftGroup: {},
  ClosedSheet: {},
  ClickedOpenPage: { messageId: Schema.String, title: Schema.String },
}

const ConversationMessages = {
  LoadedConversation: { view: ConversationView, messages: Schema.Array(ChatMessage) },
  /** A preload finished; null when it failed. */
  Preloaded: {
    loaded: Schema.NullOr(Schema.Struct({ view: ConversationView, messages: Schema.Array(ChatMessage) })),
  },
  /** An older page of the open conversation, loaded to reach its first unread message. */
  LoadedOlder: { conversationId: Schema.String, messages: Schema.Array(ChatMessage) },
  LoadedThread: { root: ChatMessage, replies: Schema.Array(ChatMessage), subscribed: Schema.Boolean },
  ChangedDraft: { key: Schema.String, value: Schema.String },
  LoadedGuests: { conversationId: Schema.String, query: Schema.String, bots: Schema.Array(BotWithStatus) },
  PressedComposerKey: { key: Schema.String, draftKey: Schema.String },
  PickedMention: { draftKey: Schema.String, handle: Schema.String },
  SelectedDraft: { key: Schema.String, start: Schema.Number, end: Schema.Number, x: Schema.Number, y: Schema.Number },
  ClickedFormat: { key: Schema.String, format: Format },
  ToggledFullEditor: { key: Schema.String },
  ToggledEmoji: { key: Schema.String },
  ChangedEmojiQuery: { value: Schema.String },
  PickedEmojiTab: { tab: Schema.String },
  PickedEmoji: { key: Schema.String, char: Schema.String },
  ClosedEmoji: {},
  SubmittedDraft: { draftKey: Schema.String },
  ToggledAlsoSend: {},
  ClickedReply: { draftKey: Schema.String, messageId: Schema.String },
  ClickedCancelReply: { draftKey: Schema.String },
  /** A quote above a reply: show the quoted message in that pane. */
  ClickedQuote: { messageId: Schema.String, pane: Schema.Literals(["main", "thread"]) },
  Sent: { clientId: Schema.String, message: ChatMessage },
  FailedSend: { clientId: Schema.String, reason: Schema.String },
  ClickedRetry: { clientId: Schema.String },
  Upserted: { message: ChatMessage },
  ClickedOpenThread: { rootId: Schema.String },
  ClickedCloseThread: {},
  ClickedRenameThread: { rootId: Schema.optional(Schema.String) },
  ChangedThreadTitle: { value: Schema.String },
  SubmittedThreadTitle: {},
  ClickedNewThread: {},
  ToggledBotDrawer: {},
  ClickedStartThread: { conversationId: Schema.String },
  ClickedCancelStartThread: {},
  // Threads list, sidebar threads, thread state
  ClickedThreadsButton: { conversationId: Schema.String },
  /** "N more" under a Room in the sidebar: that room's Threads list. */
  ClickedMoreThreads: { groupId: Schema.String, roomId: Schema.String, conversationId: Schema.String },
  ClosedThreadsPanel: {},
  PickedThreadsTab: { closed: Schema.Boolean },
  ChangedThreadsQuery: { value: Schema.String },
  LoadedThreads: { conversationId: Schema.String, page: Schema.Array(ThreadSummary) },
  /** A thread under a Room in the rooms sidebar, or a row of the Threads list. */
  ClickedThreadRow: {
    groupId: Schema.NullOr(Schema.String),
    roomId: Schema.NullOr(Schema.String),
    rootId: Schema.String,
  },
  ToggledThreadMenu: {},
  /** `rootId` is set from a sidebar thread's menu; else the open thread. */
  ClickedSetThreadClosed: { closed: Schema.Boolean, rootId: Schema.optional(Schema.String) },
  ClickedFollowThread: { on: Schema.Boolean, rootId: Schema.optional(Schema.String) },
  FollowedThread: { rootId: Schema.String, on: Schema.Boolean },
  ClickedDeleteThread: { rootId: Schema.optional(Schema.String) },
  ClickedMarkThreadRead: { rootId: Schema.String },
  ConfirmedDeleteThread: { rootId: Schema.String },
  DeletedThread: { rootId: Schema.String },
  /** Right-click on a message: opens its menu (never closes it). */
  OpenedMessageMenu: { messageId: Schema.String, pane: Schema.optional(Schema.Literals(["main", "thread"])) },
  ClosedMessageMenu: {},

  LoadedReadBy: { messageId: Schema.String, receipts: Schema.Array(MessageReceipt) },
  ToggledReadBy: {},
  /** The 1 s batch window for delivered marks ended. */
  ElapsedAcks: {},
  ClickedEdit: { messageId: Schema.String },
  ChangedEdit: { body: Schema.String },
  SubmittedEdit: {},
  CancelledEdit: {},
  FailedEdit: { messageId: Schema.String, body: Schema.String, reason: Schema.String },
  ClickedDelete: { messageId: Schema.String },
  // Select messages (SPEC decision 13)
  ClickedSelect: { messageId: Schema.String, pane: Schema.Literals(["main", "thread"]) },
  ToggledSelected: { messageId: Schema.String },
  ClickedCancelSelect: {},
  ClickedCopySelected: {},
  ClickedDeleteSelected: {},
  ConfirmedDeleteMessages: { ids: Schema.Array(Schema.String) },
  DeletedMessages: {},
  /** Forward in one message's menu, or the selection bar's. */
  ClickedForward: { messageIds: Schema.Array(Schema.String) },
  ChangedForwardQuery: { value: Schema.String },
  ToggledHideSender: { hide: Schema.Boolean },
  PickedForwardTarget: { conversationId: Schema.String },
  ClickedReact: { messageId: Schema.String, emoji: Schema.String, on: Schema.Boolean },
  ExpiredTyping: { conversationId: Schema.String, memberId: Schema.String, token: Schema.Number },
  /** `where`: the conversationId, or the thread root id when typing in a thread. */
  CooledTyping: { where: Schema.String },
  ClickedOpenChat: { personId: Schema.String },
  ClickedOpenBotChat: { botId: Schema.String },
  OpenedConversation: { conversationId: Schema.String },
}

// The Room page frame: members panel and search in the top bar.
const FrameMessages = {
  ClickedMembers: {},
  ClickedMember: { memberId: Schema.String, y: Schema.Number },
  // A message's sender (photo or name): hover shows their card at the pointer, click opens their profile.
  HoveredSender: { memberId: Schema.String, x: Schema.Number, y: Schema.Number },
  LeftSender: {},
  EnteredSenderCard: {},
  /** A hover delay ran out: show `memberId`'s card, or hide it when "". Stale unless `token` is still current. */
  ElapsedSenderHover: { token: Schema.Number, memberId: Schema.String, x: Schema.Number, y: Schema.Number },
  ClickedProfile: { memberId: Schema.String },
  ClickedViewMemberPhoto: { memberId: Schema.String },
  ClosedMemberCard: {},
  /** "Mention" in a member's menu: "@handle " at the end of the open Room's draft. */
  ClickedMentionMember: { handle: Schema.String },
  /** "Remove from Group" in a member's menu: asks first. */
  ClickedRemoveMember: { memberId: Schema.String },
  ConfirmedRemoveMember: {},
  RemovedMember: {},
  OpenedSearch: {},
  ChangedSearch: { value: Schema.String },
  ClosedSearch: {},
  LoadedSearch: { conversationId: Schema.String, query: Schema.String, results: Schema.Array(ChatMessage) },
  ClickedSearchResult: { messageId: Schema.String },
}

const BotMessages = {
  ClickedDecide: { approvalId: Schema.String, decision: ApprovalDecision },
  Decided: { approval: Approval },
  /** A question option clicked: picks it (single) or toggles it (multiSelect). */
  PickedAnswer: { approvalId: Schema.String, questionId: Schema.String, value: Schema.String },
  TypedAnswer: { approvalId: Schema.String, questionId: Schema.String, text: Schema.String },
  SubmittedAnswers: { approvalId: Schema.String },
  LoadedApprovals: { approvals: Schema.Array(Approval) },
  ClickedStop: { botId: Schema.String, turnId: Schema.String },
  Stopped: { turnId: Schema.String },
  ClickedReview: { approvalId: Schema.String },
}

const MeMessages = {
  ChangedStatusField: { field: Schema.Literals(["emoji", "text"]), value: Schema.String },
  ChangedClearAfter: { value: ClearAfter },
  SubmittedStatus: {},
  ClickedClearStatus: {},
  ToggledDnd: {},
  ToggledAccountMenu: {},
  ClosedAccountMenu: {},
  /** Arrow keys in an open menu: move focus by `step` items (0: the first). */
  MovedMenuFocus: { step: Schema.Number },
  /** Opens Set a status with my current status in the draft. */
  ClickedSetStatus: {},
  PickedStatusPreset: { emoji: Schema.String, text: Schema.String, clearAfter: ClearAfter, dnd: Schema.Boolean },
  /** The Do not disturb switch in Set a status: changes the draft only. */
  ToggledStatusDnd: {},
  SavedStatus: { status: Status },
  ChangedTheme: { theme: Theme },
  ChangedChatTheme: { theme: NawahTheme },
  /** A wallpaper tile: one of the ready ones, or none (the plain page color). Clears the photo. */
  PickedWallpaper: { wallpaper: Schema.NullOr(Wallpaper) },
  PickedWallpaperImage: { files: Schema.Array(Schema.instanceOf(File)) },
  LoadedWallpaperImage: { image: Schema.String },
  FailedWallpaperImage: { reason: Schema.String },
  RemovedWallpaperImage: {},
  /** The system light/dark setting changed (only followed in "system"). */
  ChangedSystemScheme: { dark: Schema.Boolean },
  ToggledThemePaste: {},
  ChangedThemePaste: { value: Schema.String },
  SubmittedThemePaste: {},
  ChangedProfileName: { value: Schema.String },
  SubmittedProfileName: {},
  SavedProfile: { person: Person },
  FailedProfile: { reason: Schema.String },
  ChangedProfileHandle: { value: Schema.String },
  /** The server refused the new @handle (taken). */
  FailedProfileHandle: { reason: Schema.String },
  ToggledPhotoMenu: {},
  ClosedPhotoMenu: {},
  ClickedViewPhoto: {},
  ClickedViewBotPhoto: { botId: Schema.String },
  OpenedSelect: { key: Schema.String },
  ClosedSelect: {},
  ChangedPasswordField: { field: Schema.Literals(["current", "next", "confirm"]), value: Schema.String },
  ClickedChangePassword: {},
  SubmittedPassword: {},
  ChangedPassword: {},
  FailedPassword: { reason: Schema.String },
  LoadedSessions: { sessions: Schema.Array(SessionInfo) },
  ClickedRevokeSession: { sessionId: Schema.String },
  ClickedRevokeOtherSessions: {},
  ChangedLocale: { locale: LocalePref },
  LoadedMePage: { connectors: Schema.Array(Connector), bots: Schema.Array(BotWithStatus) },
  ClickedConnect: {},
  CreatedLink: { link: ConnectorLink },
  ClickedCopy: { text: Schema.String },
  Copied: {},
  ResetCopied: {},
  ExpiredLink: { code: Schema.String },
  ClickedRevoke: { connectorId: Schema.String },
  ConfirmedRevoke: { connectorId: Schema.String },
  TickedConnectors: {},
  Revoked: {},
  ClickedBotSettings: { botId: Schema.String },
  ChangedBotSetting: {
    field: Schema.Literals(["displayName", "replyIn", "chatMode", "guestAccess", "runtimeMode", "model"]),
    value: Schema.String,
  },
  SubmittedBotSettings: {},
  /** A "single" Bot chat starts over. */
  ClickedNewConversation: { conversationId: Schema.String },
  /** A Bot chat's threads list: the search and the Active / Closed tab. */
  ChangedBotThreadsQuery: { value: Schema.String },
  /** A row of a Bot chat's threads list; one the Bot hasn't answered yet is no thread on the server so far. */
  ClickedBotThread: { rootId: Schema.String },
  SavedBot: {},
  /** `botId: null` is my own photo. */
  PickedAccountPhoto: { botId: Schema.NullOr(Schema.String), files: Schema.Array(Schema.instanceOf(File)) },
  ClickedRemoveAccountPhoto: { botId: Schema.NullOr(Schema.String) },
  SavedMyPhoto: { person: Person },
  SavedBotPhoto: { bot: Bot },
  FailedAccountPhoto: { botId: Schema.NullOr(Schema.String), reason: Schema.String },
  DeletedBot: {},
  LoadedRules: { botId: Schema.String, rules: Schema.Array(ApprovalRule) },
  ClickedRemoveRule: { botId: Schema.String, ruleId: Schema.String },
  ClickedDeleteBot: { botId: Schema.String },
  // Bot access (SPEC permissions §C, §D)
  ChangedBotTab: { tab: BotTab },
  ChangedRecipe: { field: Schema.Literals(["soul", "instructions"]), value: Schema.String },
  SubmittedRecipe: {},
  /** An Access choice, saved at once: `value` is the field's new value (JSON for `levelCaps`, "true"/"false" for `paused`). */
  ChangedBotAccess: {
    botId: Schema.String,
    field: Schema.Literals(["useAccess", "guestAccess", "chatAccess", "runsOn", "paused", "levelCaps"]),
    value: Schema.String,
  },
  PatchedBot: { bot: Bot, toast: Schema.optionalKey(Schema.String) },
  LoadedGrants: { botId: Schema.String, grants: Schema.Array(BotGrant) },
  GotGrant: { grant: BotGrant },
  RemovedGrant: { botId: Schema.String, subjectKind: GrantSubjectKind, subjectId: Schema.String },
  ChangedGrantQuery: { value: Schema.String },
  LoadedGrantPeople: { query: Schema.String, people: Schema.Array(PersonWithStatus) },
  PickedGrant: { botId: Schema.String, subjectKind: GrantSubjectKind, subjectId: Schema.String, level: GrantLevel },
  ClickedRemoveGrant: { botId: Schema.String, subjectKind: GrantSubjectKind, subjectId: Schema.String },
  LoadedRequests: { requests: Schema.Array(BotRequest) },
  ClickedAnswerRequest: { requestId: Schema.String, answer: RequestAnswer },
  AnsweredRequest: { request: BotRequest },
  /** The request was answered elsewhere (Conflict). */
  StaleRequest: { requestId: Schema.String },
  LoadedActivity: { botId: Schema.String, page: Schema.Array(BotActivityItem), more: Schema.Boolean },
  ClickedMoreActivity: { botId: Schema.String },
  LoadedRunner: { botId: Schema.String, runner: Schema.NullOr(BotRunner), toast: Schema.optionalKey(Schema.String) },
  OpenedRunner: { botId: Schema.String },
  ClosedRunner: {},
  ChangedRunner: { field: Schema.Literals(["connectorId", "projectId", "model", "runtimeMode"]), value: Schema.String },
  SubmittedRunner: {},
  ClickedRemoveRunner: { botId: Schema.String },
}

const NewMessages = {
  /** Opens the New dialog, on `kind`'s tab when given. */
  ClickedNew: { kind: Schema.optionalKey(NewKind) },
  ClosedNew: {},
  ChangedNewKind: { kind: NewKind },
  ChangedNewQuery: { value: Schema.String },
  LoadedPeople: { query: Schema.String, people: Schema.Array(PersonWithStatus) },
  ToggledPick: { person: PersonWithStatus },
  ChangedNewGroupName: { value: Schema.String },
  ChangedNewRoomName: { value: Schema.String },
  SubmittedGroup: {},
  /** `skipped`: how many people a new Group couldn't add (their "Groups" privacy rule). */
  OpenedGroup: { groupId: Schema.String, skipped: Schema.optionalKey(Schema.Number) },
  ChangedBotField: {
    field: Schema.Literals([
      "connectorId",
      "projectId",
      "handle",
      "displayName",
      "replyIn",
      "runtimeMode",
      "model",
      "soul",
      "instructions",
    ]),
    value: Schema.String,
  },
  /** The New Bot template; "" goes back to the picker. */
  PickedBotTemplate: { template: Schema.String },
  LoadedProjects: { connectorId: Schema.String, projects: Schema.Array(T3Project) },
  LoadedModels: { connectorId: Schema.String, models: Schema.Array(T3Model) },
  SubmittedBot: {},
}

const Files = Schema.Array(Schema.instanceOf(File))

/** The attach sheet, voice messages, and what content messages do (specs/rich-messages/SPEC.md, PR 1). */
const ContentMessages = {
  ToggledAttach: { draftKey: Schema.String },
  ClosedAttach: {},
  PickedAttachTab: { tab: Schema.Literals(ATTACH_TABS) },
  ExpandedAttach: { expanded: Schema.Boolean },
  /** Opens the system picker for the gallery (photos and videos), the camera, any file or audio. */
  ClickedAttachPick: { source: Schema.Literals(["gallery", "camera", "file", "audio"]) },
  PickedFiles: { files: Files },
  /** Files dropped on or pasted into a conversation: they open the attach sheet. */
  DroppedFiles: { draftKey: Schema.String, files: Files },
  DraggedFiles: { over: Schema.Boolean },
  ProbedFiles: { items: Schema.Array(Picked) },
  ToggledPicked: { key: Schema.String },
  ChangedCaption: { value: Schema.String },
  ChangedPollQuestion: { value: Schema.String },
  ChangedPollOption: { index: Schema.Number, value: Schema.String },
  AddedPollOption: {},
  RemovedPollOption: { index: Schema.Number },
  ToggledPollFlag: { flag: Schema.Literals(["multiple", "anonymous"]) },
  ChangedTodoTitle: { value: Schema.String },
  ChangedTodoItem: { index: Schema.Number, value: Schema.String },
  AddedTodoItem: {},
  RemovedTodoItem: { index: Schema.Number },
  ToggledTodoOthers: {},
  ChangedLocation: { field: Schema.Literals(["latitude", "longitude", "link", "title"]), value: Schema.String },
  ClickedLocate: {},
  Located: { latitude: Schema.Number, longitude: Schema.Number },
  FailedLocate: { reason: Schema.String },
  ChangedContact: { field: Schema.Literals(["query", "name", "phone", "email"]), value: Schema.String },
  PickedContactMember: { memberId: Schema.String },
  SentAttach: {},
  UploadProgressed: { clientId: Schema.String, fraction: Schema.Number },
  UploadedFile: { clientId: Schema.String, key: Schema.String, mediaId: Schema.String },
  /** The mic pressed, moved and let go (hold to record; slide toward the line's start to cancel). */
  PressedMic: { draftKey: Schema.String, x: Schema.Number },
  MovedMic: { x: Schema.Number },
  ReleasedMic: { cancel: Schema.Boolean },
  TickedRecording: { ms: Schema.Number },
  RecordedVoice: {
    draftKey: Schema.String,
    /** The recording, kept in `content/files.ts`. */
    key: Schema.String,
    name: Schema.String,
    type: Schema.String,
    size: Schema.Number,
    durationMs: Schema.Number,
    waveform: Schema.Array(Schema.Number),
  },
  CancelledRecording: {},
  FailedRecording: { reason: Schema.String },
  ClickedPollOption: { messageId: Schema.String, optionId: Schema.String },
  ClickedVote: { messageId: Schema.String },
  ClickedRetractVote: { messageId: Schema.String },
  ClickedClosePoll: { messageId: Schema.String },
  ClickedTodoItem: { messageId: Schema.String, itemId: Schema.String, done: Schema.Boolean },
  OpenedMedia: { messageId: Schema.String, index: Schema.Number },
  MovedMedia: { delta: Schema.Number },
  ToggledZoom: {},
}

// Contacts, privacy and blocking (SPEC permissions §B). None of these push live events: each answer is applied here.
const PrivacyMessages = {
  LoadedContacts: { people: Schema.Array(PersonWithStatus) },
  ChangedContactsQuery: { value: Schema.String },
  /** Add to contacts, or Edit contact: the name dialog. */
  ClickedEditContact: { personId: Schema.String },
  ChangedContactName: { value: Schema.String },
  SubmittedContact: {},
  SavedContact: { people: Schema.Array(PersonWithStatus), added: Schema.Boolean },
  ClickedRemoveContact: { personId: Schema.String },
  ConfirmedRemoveContact: {},
  RemovedContact: { personId: Schema.String, name: Schema.String },
  /** Block or Unblock on a profile, in Blocked people, or in a blocked Chat; always confirmed first. */
  ClickedBlock: { personId: Schema.String, block: Schema.Boolean },
  ConfirmedBlock: {},
  Blocked: { people: Schema.Array(PersonWithStatus), name: Schema.NullOr(Schema.String) },
  Unblocked: { personId: Schema.String, name: Schema.String },
  LoadedBlocked: { people: Schema.Array(PersonWithStatus) },
  PickedPrivacyBase: { key: PrivacyKey, base: PrivacyBase },
  ClickedRemoveException: { key: PrivacyKey, list: Schema.Literals(["allow", "deny"]), personId: Schema.String },
  ToggledReadReceipts: {},
  SavedPrivacy: { settings: PrivacySettings },
  /** Opens the person picker for a rule's list, Blocked people, or a new Contact. */
  ClickedPickPeople: {
    target: Schema.Literals(["allow", "deny", "block", "contact"]),
    key: Schema.NullOr(PrivacyKey),
  },
  ChangedPickerQuery: { value: Schema.String },
  FoundPickerPeople: { query: Schema.String, people: Schema.Array(PersonWithStatus) },
  ToggledPickedPerson: { personId: Schema.String },
  SubmittedPicker: {},
  /** Show (or hide again) one message from a blocked person. */
  ToggledBlockedMessage: { messageId: Schema.String },
  /** The toast's Invite link: a new Group couldn't add some people. */
  ClickedToastInvite: { groupId: Schema.String },
}

/** Roles, bans, overwrites and private rooms (SPEC permissions §A). */
const RoleMessages = {
  LoadedRoles: { groupId: Schema.String, roles: Schema.Array(Role) },
  UpsertedRole: { role: Role, open: Schema.Boolean },
  DeletedRole: { groupId: Schema.String, roleId: Schema.String },
  UpdatedMember: { member: GroupMember },
  LoadedBans: { groupId: Schema.String, bans: Schema.Array(GroupBan), more: Schema.Boolean, full: Schema.Boolean },
  Banned: { groupId: Schema.String },
  Unbanned: { groupId: Schema.String, memberId: Schema.String },
  Transferred: { groupId: Schema.String },
  LoadedOverwrites: { kind: Schema.String, id: Schema.String, list: Schema.Array(Overwrite) },
  GotTabInvite: { groupId: Schema.String, code: Schema.String },
  // Roles tab and role page
  ClickedRole: { roleId: Schema.NullOr(Schema.String) },
  ClickedNewRole: {},
  ChangedRoleName: { value: Schema.String },
  SubmittedRoleName: {},
  ClickedRoleColor: { color: Schema.NullOr(Schema.String) },
  ToggledRoleOption: { option: Schema.Literals(["hoist", "mentionable"]), on: Schema.Boolean },
  ToggledRoleFlag: { flag: Schema.String, on: Schema.Boolean },
  ToggledRoleMenu: {},
  ClickedGiveRole: { memberId: Schema.String, roleId: Schema.String, on: Schema.Boolean },
  PressedRoleHandle: { roleId: Schema.String, y: Schema.Number },
  DraggedRole: { y: Schema.Number },
  DroppedRole: {},
  SteppedRole: { roleId: Schema.String, by: Schema.Number },
  // Members, Bans, General
  ToggledMemberMenu: { memberId: Schema.NullOr(Schema.String) },
  ClickedRemoveFromGroup: { memberId: Schema.String, name: Schema.String },
  ClickedConfirm: { kind: Schema.Literals(["ban", "deleteRole", "transfer"]), id: Schema.String, name: Schema.String },
  CancelledConfirm: {},
  ConfirmedConfirm: {},
  ClickedUnban: { memberId: Schema.String },
  ClickedMoreBans: {},
  PickedOwner: { personId: Schema.String },
  // Room and Section Permissions, Add room's Private
  SelectedScopeTab: { perms: Schema.Boolean },
  PickedTarget: { target: Schema.String },
  ToggledTargetMenu: {},
  AddedTarget: { target: Schema.String },
  ClickedOverwrite: {
    target: Schema.String,
    flag: Schema.String,
    state: Schema.Literals(["allow", "inherit", "deny"]),
  },
  ToggledPrivateRoom: { on: Schema.Boolean },
  ToggledPrivateMenu: {},
  PickedPrivate: { target: Schema.String, on: Schema.Boolean },
}

const JoinMessages = {
  LoadedInvite: { preview: InvitePreview },
  FailedInvite: { reason: Schema.String },
  ClickedJoin: { code: Schema.String },
}

export const Message = UiSchema.TaggedEnum({
  ...AuthMessages,
  ...ShellMessages,
  ...GroupMessages,
  ...ConversationMessages,
  ...FrameMessages,
  ...BotMessages,
  ...MeMessages,
  ...NewMessages,
  ...JoinMessages,
  ...PrivacyMessages,
  ...ContentMessages,
  ...RoleMessages,
})
export type Message = typeof Message.Type

export const replyInValue = (v: string): ReplyIn => (v === "mention-or-reply" ? "mention-or-reply" : "mention")
export const guestAccessValue = (v: string): GuestAccess => (v === "groups" || v === "everyone" ? v : "off")
