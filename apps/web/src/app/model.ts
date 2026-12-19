import {
  ConnectorLink,
  ConversationMembers,
  Invite,
  InvitePreview,
  Message as ChatMessage,
  MessageReceipt,
  ModelSelection,
  PersonWithStatus,
  PrivacyKey,
  BotWithStatus,
  ChatMode,
  GuestAccess,
  ReplyIn,
  RuntimeMode,
  SessionInfo,
  MediaUpload,
  NewContent,
} from "@nawah/contracts"
import { DEFAULT_THEME, NawahTheme } from "@nawah/ui/theme"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { ATTACH_TABS, emptyStore, Store } from "@nawah/client"
import { AppRoute } from "./route.ts"

export const Theme = Schema.Literals(["light", "dark", "system"])
export type Theme = typeof Theme.Type

export const LocalePref = Schema.Literals(["en", "ar", "system"])
export type LocalePref = typeof LocalePref.Type

export const ClearAfter = Schema.Literals(["never", "30m", "1h", "4h", "today"])
export type ClearAfter = typeof ClearAfter.Type

export const NewKind = Schema.Literals(["chat", "group", "bot"])
export type NewKind = typeof NewKind.Type

/**
 * A file a message uploads before it sends: `key` finds it (`content/files.ts`), `preview` is an object URL for the
 * pending bubble ("" for none).
 */
export const Upload = Schema.Struct({
  key: Schema.String,
  type: Schema.String,
  size: Schema.Number,
  meta: MediaUpload,
  preview: Schema.String,
  /** Set once the file is uploaded, so a retry of the send doesn't upload it again. */
  mediaId: Schema.optionalKey(Schema.String),
})
export type Upload = typeof Upload.Type

/** A message I sent that the server hasn't confirmed yet. */
export const Pending = Schema.Struct({
  clientId: Schema.String,
  conversationId: Schema.String,
  body: Schema.String,
  threadRootId: Schema.NullOr(Schema.String),
  alsoSentToRoom: Schema.Boolean,
  replyToId: Schema.NullOr(Schema.String),
  failed: Schema.Boolean,
  /** A location, contact, poll or to-do list. */
  content: Schema.optionalKey(Schema.NullOr(NewContent)),
  /** Files that become a media message once uploaded, and how far the upload is (0–1). */
  uploads: Schema.optionalKey(Schema.Array(Upload)),
  progress: Schema.optionalKey(Schema.Number),
})

/** A file picked in the attach sheet, measured (`ProbeFiles`): `key` finds the File, `url` is its preview tile's. */
export const Picked = Schema.Struct({
  key: Schema.String,
  name: Schema.String,
  type: Schema.String,
  size: Schema.Number,
  url: Schema.String,
  kind: Schema.Literals(["image", "video", "audio", "file"]),
  width: Schema.NullOr(Schema.Number),
  height: Schema.NullOr(Schema.Number),
  durationMs: Schema.NullOr(Schema.Number),
})
export type Picked = typeof Picked.Type

/** The attach sheet (phone) or popover (desktop) of one composer, and each tab's form. */
export const Attach = Schema.Struct({
  draftKey: Schema.String,
  tab: Schema.Literals(ATTACH_TABS),
  expanded: Schema.Boolean,
  /** Everything picked in this tab, in pick order; `selected` is what sends. */
  pool: Schema.Array(Picked),
  selected: Schema.Array(Picked),
  caption: Schema.String,
  poll: Schema.Struct({
    question: Schema.String,
    options: Schema.Array(Schema.String),
    multiple: Schema.Boolean,
    anonymous: Schema.Boolean,
  }),
  todo: Schema.Struct({ title: Schema.String, items: Schema.Array(Schema.String), othersCanMark: Schema.Boolean }),
  location: Schema.Struct({
    latitude: Schema.String,
    longitude: Schema.String,
    link: Schema.String,
    title: Schema.String,
    locating: Schema.Boolean,
  }),
  contact: Schema.Struct({ query: Schema.String, name: Schema.String, phone: Schema.String, email: Schema.String }),
  error: Schema.NullOr(Schema.String),
})
export type Attach = typeof Attach.Type
export type Pending = typeof Pending.Type

/** A sign-up or sign-in field. */
export const AuthField = Schema.Literals(["email", "password", "handle", "displayName"])
export type AuthField = typeof AuthField.Type

/** The signed-out screens: the welcome story, sign in, and sign up in two steps (account, then profile). */
export const AuthForm = Schema.Struct({
  stage: Schema.Literals(["welcome", "sign-in", "sign-up"]),
  /** Sign-up step: 1 account (email, password), 2 profile (name, handle). */
  step: Schema.Literals([1, 2]),
  /** Welcome story: the slide on screen and how long it has played (ms). */
  slide: Schema.Number,
  elapsed: Schema.Number,
  /** Held down or paused with Space. */
  paused: Schema.Boolean,
  /** How long the current press has been held (ms), null without one: a long hold only pauses, its release doesn't move. */
  heldMs: Schema.NullOr(Schema.Number),
  /** prefers-reduced-motion: no fill, no auto-advance. */
  still: Schema.Boolean,
  email: Schema.String,
  password: Schema.String,
  handle: Schema.String,
  displayName: Schema.String,
  showPassword: Schema.Boolean,
  /** One line under each wrong field. */
  errors: Schema.Struct({
    email: Schema.optionalKey(Schema.String),
    password: Schema.optionalKey(Schema.String),
    handle: Schema.optionalKey(Schema.String),
    displayName: Schema.optionalKey(Schema.String),
  }),
  /** A failure that names no field. */
  error: Schema.NullOr(Schema.String),
  busy: Schema.Boolean,
  /** The new account's name while its celebration plays (right after sign-up), else null. */
  celebrate: Schema.NullOr(Schema.String),
})
export type AuthForm = typeof AuthForm.Type

export const STORY_SLIDES = 4
export const STORY_MS = 5000

export const emptyAuth: AuthForm = {
  stage: "welcome",
  step: 1,
  slide: 0,
  elapsed: 0,
  paused: false,
  heldMs: null,
  still: false,
  email: "",
  password: "",
  handle: "",
  displayName: "",
  showPassword: false,
  errors: {},
  error: null,
  busy: false,
  celebrate: null,
}

/** Group settings tabs; Members is the default. */
export const GroupTab = Schema.Literals(["general", "members", "roles", "bans", "invites", "rooms"])
export type GroupTab = typeof GroupTab.Type

/** Bot settings tabs; General is the default. */
export const BotTab = Schema.Literals(["general", "recipe", "access", "activity"])
export type BotTab = typeof BotTab.Type

/** "Run on my computer" for one Bot: the choices before they are saved. `projectId` "" is the Bot's own folder, `model` "" its model. */
export const RunnerDraft = Schema.Struct({
  botId: Schema.String,
  connectorId: Schema.String,
  projectId: Schema.String,
  model: Schema.String,
  runtimeMode: RuntimeMode,
})
export type RunnerDraft = typeof RunnerDraft.Type

export const Sheet = UiSchema.TaggedEnum({
  /** One place to add people (an invite link) and Bots. */
  AddMembers: { groupId: Schema.String, invite: Schema.NullOr(Invite) },
  /** `icon` and `sectionId` are "" for none. */
  AddRoom: {
    groupId: Schema.String,
    name: Schema.String,
    sectionId: Schema.String,
    icon: Schema.String,
    /** The "Private" switch, who may see it (role and member ids), and its picker menu. */
    private: Schema.optionalKey(Schema.Boolean),
    roleIds: Schema.optionalKey(Schema.Array(Schema.String)),
    memberIds: Schema.optionalKey(Schema.Array(Schema.String)),
    privateMenu: Schema.optionalKey(Schema.Boolean),
  },
  /** Owner and admins edit a room's name, topic, icon and section. "" is none. `fromGroup`: Back returns to Group settings. */
  RoomSettings: {
    fromGroup: Schema.Boolean,
    groupId: Schema.String,
    roomId: Schema.String,
    name: Schema.String,
    topic: Schema.String,
    icon: Schema.String,
    sectionId: Schema.String,
    /** The Permissions tab (with ManageRoles): open, the picked target ("role:id" / "member:id"), its add menu, and targets added here. */
    perms: Schema.optionalKey(Schema.Boolean),
    target: Schema.optionalKey(Schema.NullOr(Schema.String)),
    targetMenu: Schema.optionalKey(Schema.Boolean),
    extraTargets: Schema.optionalKey(Schema.Array(Schema.String)),
  },
  /** Delete a room and its messages, after a confirm. */
  DeleteRoom: { groupId: Schema.String, roomId: Schema.String, name: Schema.String },
  /** Remove a person or Bot from a Group, after a confirm. */
  RemoveMember: { groupId: Schema.String, memberId: Schema.String, name: Schema.String },
  /** A new section (`sectionId` null) or one to rename or delete. `fromGroup`: Back returns to Group settings. */
  SectionSettings: {
    fromGroup: Schema.Boolean,
    groupId: Schema.String,
    sectionId: Schema.NullOr(Schema.String),
    name: Schema.String,
    /** The Permissions tab (with ManageRoles): open, the picked target ("role:id" / "member:id"), its add menu, and targets added here. */
    perms: Schema.optionalKey(Schema.Boolean),
    target: Schema.optionalKey(Schema.NullOr(Schema.String)),
    targetMenu: Schema.optionalKey(Schema.Boolean),
    extraTargets: Schema.optionalKey(Schema.Array(Schema.String)),
  },
  /** Photo, name, rooms and members. Owner and admins edit; `error` is the server's answer, shown inline. */
  GroupSettings: {
    groupId: Schema.String,
    name: Schema.String,
    members: Schema.NullOr(ConversationMembers),
    error: Schema.NullOr(Schema.String),
    /** The open tab (Members when absent) and the member search. */
    // "settings" is a retired tab kept so an old value still parses; it shows Members.
    tab: Schema.optionalKey(Schema.Literals(["general", "members", "roles", "bans", "invites", "rooms", "settings"])),
    query: Schema.optionalKey(Schema.String),
    /** The name is an input in the header. */
    renaming: Schema.optionalKey(Schema.Boolean),
    /** A new Section's name while its input is open. */
    newSection: Schema.optionalKey(Schema.NullOr(Schema.String)),
    /** The room whose … menu is open, and the room being edited in place. */
    roomMenu: Schema.optionalKey(Schema.NullOr(Schema.String)),
    roomEdit: Schema.optionalKey(
      Schema.NullOr(Schema.Struct({ roomId: Schema.String, name: Schema.String, topic: Schema.String })),
    ),
    /** Roles: the open role's page and its name draft; the members menu on it; a role being dragged. */
    role: Schema.optionalKey(Schema.NullOr(Schema.String)),
    roleName: Schema.optionalKey(Schema.String),
    roleMenu: Schema.optionalKey(Schema.Boolean),
    drag: Schema.optionalKey(
      Schema.NullOr(Schema.Struct({ roleId: Schema.String, startY: Schema.Number, dy: Schema.Number })),
    ),
    /** Members: the member whose … menu is open. */
    memberMenu: Schema.optionalKey(Schema.NullOr(Schema.String)),
    /** A confirm on screen: ban a member, delete a role, or transfer ownership. */
    confirm: Schema.optionalKey(
      Schema.NullOr(
        Schema.Struct({
          kind: Schema.Literals(["ban", "deleteRole", "transfer"]),
          id: Schema.String,
          name: Schema.String,
        }),
      ),
    ),
    /** General: the person picked as the new owner. Bans: another page may follow. Invites: the link's code. */
    owner: Schema.optionalKey(Schema.String),
    moreBans: Schema.optionalKey(Schema.Boolean),
    invite: Schema.optionalKey(Schema.NullOr(Schema.String)),
  },
  BotSettings: {
    botId: Schema.String,
    displayName: Schema.String,
    replyIn: ReplyIn,
    chatMode: ChatMode,
    guestAccess: GuestAccess,
    runtimeMode: RuntimeMode,
    model: Schema.NullOr(ModelSelection),
    /** The open tab (General when absent). */
    tab: Schema.optionalKey(BotTab),
    /** The recipe being edited on the Recipe tab. */
    soul: Schema.optionalKey(Schema.String),
    instructions: Schema.optionalKey(Schema.String),
    /** The Access tab's person and Group search: its text and the people found for it. */
    grantQuery: Schema.optionalKey(Schema.String),
    grantPeople: Schema.optionalKey(Schema.Array(PersonWithStatus)),
    /** The last Activity page came back short: nothing older to load. */
    activityEnd: Schema.optionalKey(Schema.Boolean),
  },
  ConfirmRevoke: { connectorId: Schema.String, name: Schema.String },
  /** Set a status: the draft is `ui.status`. */
  Status: {},
  /** A photo, full size; `key` is its `photoKey`. */
  PhotoView: { key: Schema.String, name: Schema.String },
  /** Settings › Security: the fields live in `ui.password`. */
  ChangePassword: {},
  /** Delete a thread's replies, after a confirm. */
  DeleteThread: { rootId: Schema.String },
  /** A person's or Bot's profile, opened from a message's sender or a member card. */
  Profile: { id: Schema.String },
  /** A Bot's HTML page (a "bot-html" message), full screen. */
  HtmlPage: { messageId: Schema.String, title: Schema.String },
  /** A media message's photos and videos, full screen, at `index`; `zoom` on an image. */
  MediaViewer: { messageId: Schema.String, index: Schema.Number, zoom: Schema.Boolean },
  /** Delete the selected messages, after a confirm. */
  DeleteMessages: { ids: Schema.Array(Schema.String) },
  /** My name for someone in my Contacts (`adding`: they aren't yet). "" saves no name of mine. */
  EditContact: { personId: Schema.String, name: Schema.String, adding: Schema.Boolean },
  ConfirmRemoveContact: { personId: Schema.String, name: Schema.String },
  /** Block (or unblock) someone, after a confirm. */
  ConfirmBlock: { personId: Schema.String, name: Schema.String, block: Schema.Boolean },
  /**
   * A person picker: for a privacy rule's "Always allow" / "Never allow" (`key`), Blocked people, or a new Contact.
   * `found` answers `people.search` for `query`.
   */
  PickPeople: {
    target: Schema.Literals(["allow", "deny", "block", "contact"]),
    key: Schema.NullOr(PrivacyKey),
    query: Schema.String,
    picked: Schema.Array(Schema.String),
    found: Schema.Array(PersonWithStatus),
  },
  /** Pick a Chat or Room to forward `ids` to (oldest first); the search and Show/Hide sender names. */
  Forward: { ids: Schema.Array(Schema.String), query: Schema.String, hideSender: Schema.Boolean },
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
  /** Guest Bots (`bots.guests`) for the @query being typed in a conversation. */
  mentionGuests: Schema.NullOr(
    Schema.Struct({ conversationId: Schema.String, query: Schema.String, bots: Schema.Array(BotWithStatus) }),
  ),
  pending: Schema.Record(Schema.String, Pending),
  attach: Schema.NullOr(Attach),
  /** A voice message being recorded by holding the mic: how long so far, and whether the slide passed cancel. */
  recording: Schema.NullOr(
    Schema.Struct({ draftKey: Schema.String, ms: Schema.Number, startX: Schema.Number, cancelling: Schema.Boolean }),
  ),
  /** A multiple-answer poll's picks before Vote, by message id. */
  pollPicks: Schema.Record(Schema.String, Schema.Array(Schema.String)),
  /** Files dragged over the conversation. */
  dropping: Schema.Boolean,
  editing: Schema.NullOr(Schema.Struct({ messageId: Schema.String, body: Schema.String })),
  menuFor: Schema.NullOr(Schema.String),
  /**
   * Select messages (Telegram): the flow it runs in, `where` that flow was (the conversation for "main", the thread
   * root for "thread") and what's picked, in pick order. Read it through `activeSelection`.
   */
  selecting: Schema.NullOr(
    Schema.Struct({
      pane: Schema.Literals(["main", "thread"]),
      where: Schema.String,
      ids: Schema.Array(Schema.String),
    }),
  ),
  /** Which list the message menu opened in: a thread's root shows in both. */
  menuPane: Schema.Literals(["main", "thread"]),
  /** The chat or room row whose context menu is open. */
  rowMenu: Schema.NullOr(Schema.String),
  threadRootId: Schema.NullOr(Schema.String),
  /** The conversation whose next top-level message opens as a thread (New thread in the Threads list). */
  startingThread: Schema.NullOr(Schema.String),
  /** The header's Threads list: which conversation, the Active/Closed tab and the search. */
  threadsPanel: Schema.NullOr(
    Schema.Struct({ conversationId: Schema.String, closed: Schema.Boolean, query: Schema.String }),
  ),
  /** A Bot chat's threads list (threads mode): the Active/Closed tab and the search. */
  botThreads: Schema.Struct({ query: Schema.String }),
  /** The open thread's "…" menu. */
  threadMenu: Schema.Boolean,
  /** A phone's threads drawer in a Bot chat (Telegram's topics list), opened from the composer. */
  botDrawer: Schema.Boolean,
  /** A thread picked in the rooms sidebar of another room: opened once its route is entered. */
  openThreadAfterNav: Schema.NullOr(Schema.String),
  /** A Room's members panel when the page is wide enough to dock it; per device. */
  membersOpen: Schema.Boolean,
  /** The members panel over the page, when it's too narrow to dock. */
  membersPeek: Schema.Boolean,
  /** The member whose card is open, and where on screen (`x` only for a message sender's hover card). */
  memberCard: Schema.NullOr(
    Schema.Struct({ id: Schema.String, y: Schema.Number, x: Schema.optionalKey(Schema.Number) }),
  ),
  /** Bumped by every sender hover change, so only the latest hover delay acts. */
  senderHover: Schema.Number,
  /** Search in the open conversation: null while closed; `results` null while searching. */
  search: Schema.NullOr(
    Schema.Struct({
      conversationId: Schema.String,
      query: Schema.String,
      results: Schema.NullOr(Schema.Array(ChatMessage)),
      open: Schema.Boolean,
    }),
  ),
  /** The open thread's name while it's being renamed. */
  threadRename: Schema.NullOr(Schema.String),
  /** Set on entering a route: the next Bot chat load opens its last active thread. */
  openLastThread: Schema.Boolean,
  collapsedSections: Schema.Array(Schema.String),
  sheet: Schema.NullOr(Sheet),
  /** `invite`: a Group id; the toast offers its invite link (people a new Group couldn't add). */
  toast: Schema.NullOr(
    Schema.Struct({ id: Schema.Number, text: Schema.String, invite: Schema.optionalKey(Schema.String) }),
  ),
  /** Settings › Contacts: the search. */
  contactsQuery: Schema.String,
  /** Messages from blocked people I chose to Show. */
  shownBlocked: Schema.Array(Schema.String),
  theme: Theme,
  /** Accent, my bubbles and wallpaper; per device, like `theme`. */
  chatTheme: NawahTheme,
  /** This device's wallpaper photo (a JPEG data URL), shown instead of the theme's wallpaper; never in theme JSON. */
  wallpaperImage: Schema.NullOr(Schema.String),
  /** Why the last picked photo was refused. */
  wallpaperError: Schema.NullOr(Schema.String),
  /** The room search in a Group card, for that Group only. */
  /** The Paste theme JSON box, while open; its error. */
  themePaste: Schema.NullOr(Schema.String),
  themeError: Schema.NullOr(Schema.String),
  /** Settings › Profile: the name being edited (null: unchanged) and the server's last refusal. */
  profileName: Schema.NullOr(Schema.String),
  profileError: Schema.NullOr(Schema.String),
  /** The @handle draft on Profile (null: unchanged) and why the server refused it. */
  profileHandle: Schema.NullOr(Schema.String),
  handleError: Schema.NullOr(Schema.String),
  /** The View / Change / Remove menu on my photo is open. */
  photoMenu: Schema.Boolean,
  /** The key of the open Select dropdown (Bot settings, New Bot), if one is open. */
  selectOpen: Schema.NullOr(Schema.String),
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
  /** The chat list shows beside every page (wide screens); closed, it takes no space (⌘B). */
  listPinned: Schema.Boolean,
  dragging: Schema.Boolean,
  threadWidth: Schema.Number,
  /** While dragging the thread panel's edge: where the drag started, and the window's right edge. */
  threadDrag: Schema.NullOr(Schema.Struct({ x: Schema.Number, width: Schema.Number })),
  listFilter: Schema.String,
  /** Which chats the list shows, and whether its filter menu is open. */
  listKind: Schema.Literals(["all", "unread", "mentions", "people", "groups", "bots"]),
  listKindMenu: Schema.Boolean,
  /** conversation ids (main flow) and thread root ids I sent a typing ping for in the last few seconds */
  typingSent: Schema.Array(Schema.String),
  /** The Set a status draft; `dnd` saves with it. */
  status: Schema.Struct({ emoji: Schema.String, text: Schema.String, clearAfter: ClearAfter, dnd: Schema.Boolean }),
  /** The account menu at the bottom of the chat list is open. */
  accountMenu: Schema.Boolean,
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
    /** The template it started from; "" while the picker shows. */
    template: Schema.String,
    connectorId: Schema.String,
    projectId: Schema.String,
    handle: Schema.String,
    displayName: Schema.String,
    replyIn: ReplyIn,
    chatMode: ChatMode,
    soul: Schema.String,
    instructions: Schema.String,
    runtimeMode: RuntimeMode,
    model: Schema.NullOr(ModelSelection),
  }),
  /** The open "Run on my computer" card's choices, null while none is open. */
  runner: Schema.NullOr(RunnerDraft),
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
  saveRooms: "save-rooms",
  createRoom: "create-room",
  saveRoom: "save-room",
  removeMember: "remove-member",
  saveSection: "save-section",
  createBot: "create-bot",
  saveRecipe: "save-recipe",
  saveRunner: "save-runner",
  answer: (requestId: string) => `answer:${requestId}`,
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
  listPinned = true,
): Ui => ({
  sessionId,
  nextClient: 0,
  threadsPanel: null,
  botThreads: { query: "" },
  threadMenu: false,
  botDrawer: false,
  openThreadAfterNav: null,
  drafts: {},
  alsoSendToRoom: false,
  replyingTo: {},
  selection: null,
  fullEditor: null,
  emoji: null,
  recentEmoji: [],
  mentionIndex: 0,
  mentionGuests: null,
  pending: {},
  attach: null,
  recording: null,
  pollPicks: {},
  dropping: false,
  editing: null,
  menuFor: null,
  selecting: null,
  menuPane: "main",
  rowMenu: null,
  threadRootId: null,
  startingThread: null,
  membersOpen: true,
  membersPeek: false,
  memberCard: null,
  senderHover: 0,
  search: null,
  threadRename: null,
  openLastThread: false,
  collapsedSections: [],
  sheet: null,
  toast: null,
  contactsQuery: "",
  shownBlocked: [],
  theme,
  chatTheme,
  wallpaperImage: null,
  wallpaperError: null,
  themePaste: null,
  themeError: null,
  profileName: null,
  profileError: null,
  profileHandle: null,
  handleError: null,
  photoMenu: false,
  selectOpen: null,
  password: emptyPassword,
  sessions: null,
  locale,
  listWidth,
  listPinned,
  dragging: false,
  threadWidth,
  threadDrag: null,
  listFilter: "",
  listKind: "all",
  listKindMenu: false,
  typingSent: [],
  status: { emoji: "", text: "", clearAfter: "never", dnd: false },
  accountMenu: false,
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
    template: "",
    connectorId: "",
    projectId: "",
    handle: "",
    displayName: "",
    replyIn: "mention",
    chatMode: "threads",
    soul: "",
    instructions: "",
    runtimeMode: "auto",
    model: null,
  },
  runner: null,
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
  readonly wallpaperImage?: string | undefined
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
  auth: emptyAuth,
  ui: {
    ...initialUi(o.sessionId, o.theme, o.listWidth, o.threadWidth, o.chatTheme, o.locale, o.listPinned),
    recentEmoji: o.recentEmoji ?? [],
    wallpaperImage: o.wallpaperImage ?? null,
  },
})
