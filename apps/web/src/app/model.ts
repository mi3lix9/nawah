import { ConnectorLink, ConversationMembers, Invite, InvitePreview, PersonWithStatus, ReplyIn } from "@nawah/contracts"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { emptyStore, Store } from "../client/store.ts"
import { AppRoute } from "./route.ts"

export const Theme = Schema.Literals(["light", "dark", "system"])
export type Theme = typeof Theme.Type

export const ClearAfter = Schema.Literals(["never", "30m", "1h", "4h", "today"])
export type ClearAfter = typeof ClearAfter.Type

export const NewKind = Schema.Literals(["chat", "group-chat", "group", "bot"])
export type NewKind = typeof NewKind.Type

/** A message I sent that the server hasn't confirmed yet. */
export const Pending = Schema.Struct({
  clientId: Schema.String,
  conversationId: Schema.String,
  body: Schema.String,
  threadRootId: Schema.NullOr(Schema.String),
  alsoSentToRoom: Schema.Boolean,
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
  Invite: { invite: Schema.NullOr(Invite) },
  AddRoom: { groupId: Schema.String, name: Schema.String, sectionId: Schema.String },
  AddBot: { groupId: Schema.String },
  Members: { groupId: Schema.String, members: Schema.NullOr(ConversationMembers) },
  BotSettings: { botId: Schema.String, displayName: Schema.String, replyIn: ReplyIn },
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
  mentionIndex: Schema.Number,
  pending: Schema.Record(Schema.String, Pending),
  editing: Schema.NullOr(Schema.Struct({ messageId: Schema.String, body: Schema.String })),
  menuFor: Schema.NullOr(Schema.String),
  threadRootId: Schema.NullOr(Schema.String),
  /** Set on entering a route: the next Bot chat load opens its last active thread. */
  openLastThread: Schema.Boolean,
  groupMenu: Schema.Boolean,
  collapsedSections: Schema.Array(Schema.String),
  sheet: Schema.NullOr(Sheet),
  toast: Schema.NullOr(Schema.Struct({ id: Schema.Number, text: Schema.String })),
  theme: Theme,
  listWidth: Schema.Number,
  dragging: Schema.Boolean,
  listFilter: Schema.String,
  /** conversation ids I sent a typing ping for in the last few seconds */
  typingSent: Schema.Array(Schema.String),
  status: Schema.Struct({ emoji: Schema.String, text: Schema.String, clearAfter: ClearAfter }),
  link: Schema.NullOr(ConnectorLink),
  copied: Schema.Boolean,
  /** The connector link's `expiresAt` has passed. */
  linkExpired: Schema.Boolean,
  newKind: NewKind,
  newQuery: Schema.String,
  newResults: Schema.Array(PersonWithStatus),
  newPicked: Schema.Array(PersonWithStatus),
  newTitle: Schema.String,
  newGroupName: Schema.String,
  bot: Schema.Struct({
    connectorId: Schema.String,
    projectId: Schema.String,
    handle: Schema.String,
    displayName: Schema.String,
    replyIn: ReplyIn,
  }),
  join: Schema.Struct({ preview: Schema.NullOr(InvitePreview), error: Schema.NullOr(Schema.String) }),
  /** The conversation or Group id in the route that the server says doesn't exist for me. */
  missing: Schema.NullOr(Schema.String),
  /** Keys of one-shot actions in flight (see `Busy`); a second click waits for the first. */
  busy: Schema.Array(Schema.String),
  /** Heartbeat ticks since my last input; at `IDLE_TICKS` I'm idle (SPEC §8.3). */
  quietTicks: Schema.Number,
})
export type Ui = typeof Ui.Type

/** 24 heartbeats of 25 s: idle after 10 minutes without input. */
export const IDLE_TICKS = 24

/** In-flight keys for actions that must not run twice at once. */
export const Busy = {
  createGroup: "create-group",
  createGroupChat: "create-group-chat",
  createRoom: "create-room",
  createBot: "create-bot",
  join: "join",
  decide: (approvalId: string) => `decide:${approvalId}`,
  stop: (turnId: string) => `stop:${turnId}`,
} as const

export const Model = Schema.Struct({
  boot: Schema.Literals(["checking", "signed-out", "signed-in"]),
  connection: Schema.Literals(["connecting", "online", "offline"]),
  route: AppRoute,
  mobile: Schema.Boolean,
  /** Inside T3 desktop (SPEC §10.1). */
  t3: Schema.Boolean,
  store: Store,
  auth: AuthForm,
  ui: Ui,
})
export type Model = typeof Model.Type

export const initialUi = (sessionId: string, theme: Theme, listWidth: number): Ui => ({
  sessionId,
  nextClient: 0,
  drafts: {},
  alsoSendToRoom: false,
  mentionIndex: 0,
  pending: {},
  editing: null,
  menuFor: null,
  threadRootId: null,
  openLastThread: false,
  groupMenu: false,
  collapsedSections: [],
  sheet: null,
  toast: null,
  theme,
  listWidth,
  dragging: false,
  listFilter: "",
  typingSent: [],
  status: { emoji: "", text: "", clearAfter: "never" },
  link: null,
  copied: false,
  linkExpired: false,
  newKind: "chat",
  newQuery: "",
  newResults: [],
  newPicked: [],
  newTitle: "",
  newGroupName: "",
  bot: { connectorId: "", projectId: "", handle: "", displayName: "", replyIn: "mention" },
  join: { preview: null, error: null },
  missing: null,
  busy: [],
  quietTicks: 0,
})

export const initialModel = (o: {
  readonly route: AppRoute
  readonly sessionId: string
  readonly theme: Theme
  readonly listWidth: number
  readonly mobile: boolean
  readonly t3: boolean
}): Model => ({
  boot: "checking",
  connection: "connecting",
  route: o.route,
  mobile: o.mobile,
  t3: o.t3,
  store: emptyStore,
  auth: { mode: "sign-in", email: "", password: "", handle: "", displayName: "", error: null, busy: false },
  ui: initialUi(o.sessionId, o.theme, o.listWidth),
})
