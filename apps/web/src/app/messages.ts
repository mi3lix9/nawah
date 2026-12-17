import {
  Approval,
  ApprovalDecision,
  ApprovalRule,
  Bot,
  BotWithStatus,
  Connector,
  ConnectorLink,
  ConversationMembers,
  Group,
  HomeRow,
  InboxItem,
  Invite,
  InvitePreview,
  LiveEvent,
  Message as ChatMessage,
  MessageReceipt,
  Person,
  PersonWithStatus,
  ReplyIn,
  Room,
  SessionInfo,
  Status,
  T3Model,
  T3Project,
} from "@nawah/contracts"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { NawahTheme } from "@nawah/ui/theme"
import { ConversationView, GroupView } from "@nawah/client"
import { AppRoute } from "./route.ts"
import { ClearAfter, LocalePref, NewKind, Theme } from "./model.ts"

const Format = Schema.Literals(["bold", "italic", "strike", "code", "link", "bullet", "numbered", "quote", "codeblock"])

// Messages are facts, verb first in the past tense. Grouped by feature.

const AuthMessages = {
  Restored: { person: Schema.NullOr(Person) },
  ChangedAuthField: { field: Schema.Literals(["email", "password", "handle", "displayName"]), value: Schema.String },
  ToggledAuthMode: {},
  SubmittedAuth: {},
  SignedIn: { person: Person },
  FailedAuth: { reason: Schema.String },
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
  },
  ChangedListFilter: { value: Schema.String },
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
  SavedGroup: { group: Group },
  FailedGroupSettings: { reason: Schema.String },
  LoadedPhoto: { key: Schema.String, url: Schema.String },
  ClickedLeave: { groupId: Schema.String },
  LeftGroup: {},
  ClosedSheet: {},
}

const ConversationMessages = {
  LoadedConversation: { view: ConversationView, messages: Schema.Array(ChatMessage) },
  /** A preload finished; null when it failed. */
  Preloaded: {
    loaded: Schema.NullOr(Schema.Struct({ view: ConversationView, messages: Schema.Array(ChatMessage) })),
  },
  /** An older page of the open conversation, loaded to reach its first unread message. */
  LoadedOlder: { conversationId: Schema.String, messages: Schema.Array(ChatMessage) },
  LoadedThread: { root: ChatMessage, replies: Schema.Array(ChatMessage) },
  ChangedDraft: { key: Schema.String, value: Schema.String },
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
  ClickedRenameThread: {},
  ChangedThreadTitle: { value: Schema.String },
  SubmittedThreadTitle: {},
  ClickedNewThread: {},
  ToggledMessageMenu: { messageId: Schema.String },
  /** Right-click on a message: opens its menu (never closes it). */
  OpenedMessageMenu: { messageId: Schema.String },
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
  ClickedReact: { messageId: Schema.String, emoji: Schema.String, on: Schema.Boolean },
  ExpiredTyping: { conversationId: Schema.String, memberId: Schema.String, token: Schema.Number },
  CooledTyping: { conversationId: Schema.String },
  ClickedOpenChat: { personId: Schema.String },
  ClickedOpenBotChat: { botId: Schema.String },
  OpenedConversation: { conversationId: Schema.String },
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

const InboxMessages = {
  LoadedInbox: { items: Schema.Array(InboxItem) },
  ClickedInboxItem: { id: Schema.String },
  ClickedMarkAllRead: {},
}

const MeMessages = {
  ChangedStatusField: { field: Schema.Literals(["emoji", "text"]), value: Schema.String },
  ChangedClearAfter: { value: ClearAfter },
  SubmittedStatus: {},
  ClickedClearStatus: {},
  ToggledDnd: {},
  SavedStatus: { status: Status },
  ChangedTheme: { theme: Theme },
  ChangedChatTheme: { theme: NawahTheme },
  /** The system light/dark setting changed (only followed in "system"). */
  ChangedSystemScheme: { dark: Schema.Boolean },
  ToggledThemePaste: {},
  ChangedThemePaste: { value: Schema.String },
  SubmittedThemePaste: {},
  ChangedProfileName: { value: Schema.String },
  SubmittedProfileName: {},
  SavedProfile: { person: Person },
  FailedProfile: { reason: Schema.String },
  ChangedPasswordField: { field: Schema.Literals(["current", "next", "confirm"]), value: Schema.String },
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
    field: Schema.Literals(["displayName", "replyIn", "runtimeMode", "model"]),
    value: Schema.String,
  },
  SubmittedBotSettings: {},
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
  OpenedGroup: { groupId: Schema.String },
  ChangedBotField: {
    field: Schema.Literals(["connectorId", "projectId", "handle", "displayName", "replyIn", "runtimeMode", "model"]),
    value: Schema.String,
  },
  LoadedProjects: { connectorId: Schema.String, projects: Schema.Array(T3Project) },
  LoadedModels: { connectorId: Schema.String, models: Schema.Array(T3Model) },
  SubmittedBot: {},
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
  ...BotMessages,
  ...InboxMessages,
  ...MeMessages,
  ...NewMessages,
  ...JoinMessages,
})
export type Message = typeof Message.Type

export const replyInValue = (v: string): ReplyIn => (v === "mention-or-reply" ? "mention-or-reply" : "mention")
