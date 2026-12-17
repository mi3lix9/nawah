import {
  ConnectorLink,
  ConversationMembers,
  Invite,
  InvitePreview,
  MessageReceipt,
  ModelSelection,
  PersonWithStatus,
  ReplyIn,
  RuntimeMode,
  SessionInfo,
} from "@nawah/contracts"
import { DEFAULT_THEME, NawahTheme } from "@nawah/ui/theme"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { emptyStore, Store } from "@nawah/client"
import { AppRoute } from "./route.ts"

export const Theme = Schema.Literals(["light", "dark", "system"])
export type Theme = typeof Theme.Type

export const LocalePref = Schema.Literals(["en", "ar", "system"])
export type LocalePref = typeof LocalePref.Type

export const ClearAfter = Schema.Literals(["never", "30m", "1h", "4h", "today"])
export type ClearAfter = typeof ClearAfter.Type

export const NewKind = Schema.Literals(["chat", "group", "bot"])
export type NewKind = typeof NewKind.Type

/** A message I sent that the server hasn't confirmed yet. */
export const Pending = Schema.Struct({
  clientId: Schema.String,
  conversationId: Schema.String,
  body: Schema.String,
  threadRootId: Schema.NullOr(Schema.String),
  alsoSentToRoom: Schema.Boolean,
  replyToId: Schema.NullOr(Schema.String),
  failed: Schema.Boolean,
})
export type Pending = typeof Pending.Type

export const AuthForm = Schema.Struct({
  mode: Schema.Literals(["sign-in", "sign-up"]),
  email: Schema.String,
  password: Schema.String,
  handle: Schema.String,
  displayName: Schema.String,
  error: Schema.NullOr(Schema.String),
  busy: Schema.Boolean,
})
export type AuthForm = typeof AuthForm.Type

export const Sheet = UiSchema.TaggedEnum({
  /** One place to add people (an invite link) and Bots. */
  AddMembers: { groupId: Schema.String, invite: Schema.NullOr(Invite) },
  /** `icon` and `sectionId` are "" for none. */
  AddRoom: { groupId: Schema.String, name: Schema.String, sectionId: Schema.String, icon: Schema.String },
  /** Owner and admins edit a room's name, topic, icon and section. "" is none. */
  RoomSettings: {
    groupId: Schema.String,
    roomId: Schema.String,
    name: Schema.String,
    topic: Schema.String,
    icon: Schema.String,
    sectionId: Schema.String,
  },
  /** A new section (`sectionId` null) or one to rename or delete. */
  SectionSettings: { groupId: Schema.String, sectionId: Schema.NullOr(Schema.String), name: Schema.String },
  /** Photo, name, rooms and members. Owner and admins edit; `error` is the server's answer, shown inline. */
  GroupSettings: {
    groupId: Schema.String,
    name: Schema.String,
    members: Schema.NullOr(ConversationMembers),
    error: Schema.NullOr(Schema.String),
  },
  BotSettings: {
    botId: Schema.String,
    displayName: Schema.String,
    replyIn: ReplyIn,
    runtimeMode: RuntimeMode,
    model: Schema.NullOr(ModelSelection),
  },
  ConfirmRevoke: { connectorId: Schema.String, name: Schema.String },
})
export type Sheet = typeof Sheet.Type

export const Ui = Schema.Struct({
  /** Random per page load; with `nextClient` it makes idempotency keys without impure update code. */
  sessionId: Schema.String,
  nextClient: Schema.Number,
  /** Composer drafts by key: a conversation id, or `t:<rootId>` for a thread. */
  drafts: Schema.Record(Schema.String, Schema.String),
  alsoSendToRoom: Schema.Boolean,
  /** The message each composer replies to, by draft key; sent with the draft. */
  replyingTo: Schema.Record(Schema.String, Schema.String),
  /** The selection in a composer, by draft key; x/y place the format menu over it. */
  selection: Schema.NullOr(
    Schema.Struct({ key: Schema.String, start: Schema.Number, end: Schema.Number, x: Schema.Number, y: Schema.Number }),
  ),
  /** The draft key whose composer is open as the full editor. */
  fullEditor: Schema.NullOr(Schema.String),
  /** The open emoji panel: its draft key, search and tab ("recent" or a category id; null is the first). */
  emoji: Schema.NullOr(Schema.Struct({ key: Schema.String, query: Schema.String, tab: Schema.String })),
  /** Emojis I picked, newest first; kept on this device. */
  recentEmoji: Schema.Array(Schema.String),
  mentionIndex: Schema.Number,
  pending: Schema.Record(Schema.String, Pending),
  editing: Schema.NullOr(Schema.Struct({ messageId: Schema.String, body: Schema.String })),
  menuFor: Schema.NullOr(Schema.String),
  threadRootId: Schema.NullOr(Schema.String),
  /** The open thread's name while it's being renamed. */
  threadRename: Schema.NullOr(Schema.String),
  /** Set on entering a route: the next Bot chat load opens its last active thread. */
  openLastThread: Schema.Boolean,
  collapsedSections: Schema.Array(Schema.String),
  sheet: Schema.NullOr(Sheet),
  toast: Schema.NullOr(Schema.Struct({ id: Schema.Number, text: Schema.String })),
  theme: Theme,
  /** Accent, my bubbles and wallpaper; per device, like `theme`. */
  chatTheme: NawahTheme,
  /** The Paste theme JSON box, while open; its error. */
  themePaste: Schema.NullOr(Schema.String),
  themeError: Schema.NullOr(Schema.String),
  /** Settings › Profile: the name being edited (null: unchanged) and the server's last refusal. */
  profileName: Schema.NullOr(Schema.String),
  profileError: Schema.NullOr(Schema.String),
  /** Settings › Security. */
  password: Schema.Struct({
    current: Schema.String,
    next: Schema.String,
    confirm: Schema.String,
    error: Schema.NullOr(Schema.String),
  }),
  sessions: Schema.NullOr(Schema.Array(SessionInfo)),
  /** The saved language choice; the running locale is set once at startup (switching reloads). */
  locale: LocalePref,
  listWidth: Schema.Number,
  /** Keep the chat list open on every page; otherwise it shrinks to a rail of avatars when a page opens. */
  listPinned: Schema.Boolean,
  dragging: Schema.Boolean,
  threadWidth: Schema.Number,
  /** While dragging the thread panel's edge: where the drag started, and the window's right edge. */
  threadDrag: Schema.NullOr(Schema.Struct({ x: Schema.Number, width: Schema.Number })),
  listFilter: Schema.String,
  /** conversation ids I sent a typing ping for in the last few seconds */
  typingSent: Schema.Array(Schema.String),
  status: Schema.Struct({ emoji: Schema.String, text: Schema.String, clearAfter: ClearAfter }),
  link: Schema.NullOr(ConnectorLink),
  copied: Schema.Boolean,
  /** The connector link's `expiresAt` has passed. */
  linkExpired: Schema.Boolean,
  /** The New dialog (Chat, Group or Bot) is open. */
  newOpen: Schema.Boolean,
  newKind: NewKind,
  newQuery: Schema.String,
  newResults: Schema.Array(PersonWithStatus),
  newPicked: Schema.Array(PersonWithStatus),
  newGroupName: Schema.String,
  newRoomName: Schema.String,
  /** Group, person and Bot photo object URLs by `id:photoUpdatedAt`; "" while loading or when it failed. */
  photos: Schema.Record(Schema.String, Schema.String),
  /** The last photo upload that failed: mine (`botId: null`) or a Bot's; shown inline next to it. */
  photoError: Schema.NullOr(Schema.Struct({ botId: Schema.NullOr(Schema.String), reason: Schema.String })),
  bot: Schema.Struct({
    connectorId: Schema.String,
    projectId: Schema.String,
    handle: Schema.String,
    displayName: Schema.String,
    replyIn: ReplyIn,
    runtimeMode: RuntimeMode,
    model: Schema.NullOr(ModelSelection),
  }),
  /** Owner's unsent answers: approvalId → questionId → picked option values and free text. */
  answering: Schema.Record(
    Schema.String,
    Schema.Record(Schema.String, Schema.Struct({ picked: Schema.Array(Schema.String), custom: Schema.String })),
  ),
  join: Schema.Struct({ preview: Schema.NullOr(InvitePreview), error: Schema.NullOr(Schema.String) }),
  /** The conversation or Group id in the route that the server says doesn't exist for me. */
  missing: Schema.NullOr(Schema.String),
  /** Keys of one-shot actions in flight (see `Busy`); a second click waits for the first. */
  busy: Schema.Array(Schema.String),
  /** Heartbeat ticks since my last input; at `IDLE_TICKS` I'm idle (SPEC §8.3). */
  quietTicks: Schema.Number,
  /**
   * The open conversation's read mark as it was when I opened it (before it moved), for the
   * "N new messages" divider; older pages loaded to reach it, and whether it was scrolled to.
   */
  unread: Schema.NullOr(
    Schema.Struct({
      conversationId: Schema.String,
      seq: Schema.Number,
      /** The newest seq loaded when I opened it; later messages don't count as new. */
      until: Schema.Number,
      pages: Schema.Number,
      loading: Schema.Boolean,
      scrolled: Schema.Boolean,
    }),
  ),
  /** Delivered marks waiting for the next batched markDelivered; `ackWait` while the 1 s wait runs. */
  acks: Schema.Array(Schema.Struct({ conversationId: Schema.String, seq: Schema.Number })),
  ackWait: Schema.Boolean,
  /** Conversations waiting to preload, and how many preloads are in flight (at most PRELOAD_CONCURRENCY). */
  preloads: Schema.Array(Schema.String),
  preloading: Schema.Number,
  /** The open message menu's "Read by": who has my message (null while loading), and if it's expanded. */
  readBy: Schema.NullOr(
    Schema.Struct({
      messageId: Schema.String,
      list: Schema.NullOr(Schema.Array(MessageReceipt)),
      open: Schema.Boolean,
    }),
  ),
})
export type Ui = typeof Ui.Type

/** 24 heartbeats of 25 s: idle after 10 minutes without input. */
export const IDLE_TICKS = 24

/** In-flight keys for actions that must not run twice at once. */
export const Busy = {
  createGroup: "create-group",
  saveGroup: "save-group",
  createRoom: "create-room",
  saveRoom: "save-room",
  saveSection: "save-section",
  createBot: "create-bot",
  join: "join",
  saveProfile: "save-profile",
  changePassword: "change-password",
  decide: (approvalId: string) => `decide:${approvalId}`,
  stop: (turnId: string) => `stop:${turnId}`,
} as const

export const Model = Schema.Struct({
  boot: Schema.Literals(["checking", "signed-out", "signed-in"]),
  connection: Schema.Literals(["connecting", "online", "offline"]),
  route: AppRoute,
  mobile: Schema.Boolean,
  /** The system's color scheme is dark (what "system" shows). */
  dark: Schema.Boolean,
  /** The window's innerWidth, for the thread panel's cap. */
  windowWidth: Schema.Number,
  /** Inside T3 desktop (SPEC §10.1). */
  t3: Schema.Boolean,
  store: Store,
  auth: AuthForm,
  ui: Ui,
})
export type Model = typeof Model.Type

export const THREAD_WIDTH = 380

export const emptyPassword = { current: "", next: "", confirm: "", error: null }

export const initialUi = (
  sessionId: string,
  theme: Theme,
  listWidth: number,
  threadWidth = THREAD_WIDTH,
  chatTheme: NawahTheme = DEFAULT_THEME,
  locale: LocalePref = "system",
  listPinned = false,
): Ui => ({
  sessionId,
  nextClient: 0,
  drafts: {},
  alsoSendToRoom: false,
  replyingTo: {},
  selection: null,
  fullEditor: null,
  emoji: null,
  recentEmoji: [],
  mentionIndex: 0,
  pending: {},
  editing: null,
  menuFor: null,
  threadRootId: null,
  threadRename: null,
  openLastThread: false,
  collapsedSections: [],
  sheet: null,
  toast: null,
  theme,
  chatTheme,
  themePaste: null,
  themeError: null,
  profileName: null,
  profileError: null,
  password: emptyPassword,
  sessions: null,
  locale,
  listWidth,
  listPinned,
  dragging: false,
  threadWidth,
  threadDrag: null,
  listFilter: "",
  typingSent: [],
  status: { emoji: "", text: "", clearAfter: "never" },
  link: null,
  copied: false,
  linkExpired: false,
  newOpen: false,
  newKind: "chat",
  newQuery: "",
  newResults: [],
  newPicked: [],
  newGroupName: "",
  newRoomName: "general",
  photos: {},
  photoError: null,
  bot: {
    connectorId: "",
    projectId: "",
    handle: "",
    displayName: "",
    replyIn: "mention",
    runtimeMode: "auto",
    model: null,
  },
  answering: {},
  join: { preview: null, error: null },
  missing: null,
  busy: [],
  quietTicks: 0,
  unread: null,
  acks: [],
  ackWait: false,
  preloads: [],
  preloading: 0,
  readBy: null,
})

export const initialModel = (o: {
  readonly route: AppRoute
  readonly sessionId: string
  readonly theme: Theme
  readonly locale?: LocalePref | undefined
  readonly listWidth: number
  readonly listPinned?: boolean | undefined
  readonly threadWidth?: number | undefined
  readonly chatTheme?: NawahTheme | undefined
  readonly windowWidth: number
  readonly mobile: boolean
  readonly dark?: boolean | undefined
  readonly t3: boolean
  readonly recentEmoji?: ReadonlyArray<string> | undefined
}): Model => ({
  boot: "checking",
  connection: "connecting",
  route: o.route,
  mobile: o.mobile,
  dark: o.dark ?? false,
  windowWidth: o.windowWidth,
  t3: o.t3,
  store: emptyStore,
  auth: { mode: "sign-in", email: "", password: "", handle: "", displayName: "", error: null, busy: false },
  ui: {
    ...initialUi(o.sessionId, o.theme, o.listWidth, o.threadWidth, o.chatTheme, o.locale, o.listPinned),
    recentEmoji: o.recentEmoji ?? [],
  },
})
