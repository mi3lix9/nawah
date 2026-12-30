// In-memory Nawah server for `?fake=1`. Plain mutable state plus timers that
// simulate other people and the Atlas Bot. Never shipped unless the flag is set.
import {
  type ReportNotice,
  DELETED_HANDLE,
  DELETED_NAME,
  type DeletionPlan,
  noticeAhead,
  type PolicyNotice,
  type MessageSticker,
  type Sticker,
  type StickerSpan,
  keepStickers,
  BOT_AVATARS,
  BOT_AGENT_DEFAULTS,
  MESSAGE_AGENT_DEFAULTS,
  bitOf,
  CAPABILITY_BOT_RECIPES,
  CAPABILITY_BOT_SKILLS,
  CAPABILITY_SKILLS,
  commandPrefix,
  findLinks,
  type LinkChoice,
  type LinkPreview,
  DEFAULT_LEVEL_CAPS,
  EVERYONE_DEFAULT,
  findMentionTokens,
  DEFAULT_PRIVACY,
  DEFAULT_PRIVACY_RULE,
  contentWords,
  MAX_BLOCKS,
  MAX_CONTACTS,
  MAX_POST_TAGS,
  MAX_ROOM_TAGS,
  roundLastSeen,
  ruleAllows,
  PERMISSIONS,
  OPEN_RULES,
  type GroupId,
  type MyServer,
  type ServerInfo,
  type ServerRules,
  type Answers,
  RECEIPT_TIMES_MS,
  FAILURES,
  type FailureCode,
  type SharedKind,
  searchText,
  type Approval,
  type ApprovalDecision,
  type ApprovalRule,
  type Bot,
  type BotActivityItem,
  type BotSkill,
  type NewBotTemplate,
  type BotGrant,
  type BotRequest,
  type BotGroupPlace,
  type BotStatus,
  type GrantLevel,
  type GrantSubjectKind,
  type RequestAnswer,
  type Connector,
  type Content,
  type Conversation,
  type ThreadCursor,
  type ThreadSummary,
  type ConversationMembers,
  GROUP_EVENT_REF,
  type Group,
  type GroupEvent,
  type GroupMember,
  type RemoverShown,
  type SystemMessageSettings,
  type GroupPhoto,
  type HomeRow,
  type InboxItem,
  type Invite,
  type LiveEvent,
  type LocalId as LocalIdSchema,
  MAX_MEDIA_BYTES,
  MAX_PINS,
  type Media,
  type MediaUpload,
  type Message,
  type MessageKind,
  type MessageReceipt,
  type Person,
  type PersonWithStatus,
  type PinnedMessage,
  type PrivacyKey,
  type PrivacyRule,
  type PrivacySettings,
  type Receipt,
  REPLY_EXCERPT,
  type NewContent,
  type NewPost,
  type Room,
  type RoomKind,
  type RoomTag,
  type Section,
  type SessionInfo,
  type Status,
  type StoryRef,
  type ModelSelection,
  type Question,
  type RuntimeMode,
  type T3Model,
  type T3Project,
  type TodoItem,
  type TodoMark,
  type TurnStep,
} from "@nawah/contracts"
import type { PolicyFacts } from "@nawah/contracts/policies"
import { messageText } from "../html.ts"

/** links.preview in the fake: the same made-up card for any page, no fetch. */
export const fakeLinkPreview = (url: string): LinkPreview => {
  const host = new URL(url).host
  return {
    url,
    siteName: host,
    title: `Preview of ${host}`,
    description: "A page the fake server pretends to have fetched, so the card has something to show.",
    image: null,
  }
}
import { beMember, seedBigGroup } from "./groups.ts"
import { FakeChannels } from "./channels.ts"
import { consentFields, FakeConsents } from "./consents.ts"
import { FakeReports } from "./reports.ts"
import { FakeChats } from "./chats.ts"
import { FakeCompany } from "./company.ts"
import { FakeFilter } from "./filter.ts"
import { FakeFolders } from "./folders.ts"
import { FakeGroupLife } from "./groupLife.ts"
import { MEMBER_CAP } from "../roles.ts"
import { spansOf } from "../stickers.ts"
import { FakeStickers } from "./stickers.ts"
import { FakePush } from "./push.ts"
import { FakeStatusRules } from "./statusRules.ts"
import { FakeTrouble } from "./trouble.ts"
import { FakeAgents } from "./agents.ts"
import { FakeBotKinds } from "./botKinds.ts"
import { FakeRoleBook } from "./roleBook.ts"
import type { BotEdit, PlacePatch } from "../botModel.ts"
import { FakeStories, refOf } from "./stories.ts"
import { FakeSummaries } from "./summaries.ts"
import { FakeTemplates } from "./templates.ts"

/** Branded ids are strings at runtime; the fake builds them freely. */
const id = <T>(s: string | null) => s as T
type LocalId = typeof LocalIdSchema.Type
const uuid = () =>
  "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))
const unique = (ids: ReadonlyArray<string>) => new Set(ids).size === ids.length

/** What a Bot has before its owner changes who may use it: today's behavior. */
const BOT_ACCESS_DEFAULTS = {
  useAccess: "members",
  chatAccess: "owner",
  levelCaps: DEFAULT_LEVEL_CAPS,
  paused: false,
  hideInT3: true,
  soul: "",
  instructions: "",
  recipeVersion: 0,
  runsOn: "owner",
  ownFolder: false,
  gatesFollowMode: true,
  kind: "everywhere",
  homeGroupId: null,
  template: null,
  // Filled in where the Bot is stored (`consentFields`).
  ownerName: "",
  aiCompany: null,
  privacyUrl: null,
  websiteUrl: null,
} as const

const NO_PLACE: Required<PlacePatch> = {
  mode: null,
  memberMode: null,
  limitMode: null,
  replyIn: null,
  useAccess: null,
  instructions: "",
}

/** A failure the server names with a code. */
const refuse = (tag: "Forbidden" | "Invalid", code: FailureCode) => new FakeError(tag, FAILURES[code], code)

export class FakeError extends Error {
  constructor(
    readonly tag: "NotFound" | "Forbidden" | "Invalid" | "Conflict" | "AgainstRules",
    message: string,
    readonly code?: FailureCode,
  ) {
    super(message)
  }
}

interface Turn {
  readonly id: string
  readonly botId: string
  /** Like the server: the turn's reply, steps and approvals all go in this thread; null in a "single" bot-chat. */
  readonly rootId: string | null
  readonly conversationId: string
  readonly replyId: string
  text: string
  approvalId: string | null
  /** The to-do list's texts, when the turn keeps one. */
  todos: ReadonlyArray<string>
  done: boolean
  timers: Array<ReturnType<typeof setTimeout>>
}

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export class FakeDb {
  /** Who is signed in: Ali, or the account `newAccount` made. */
  meId: string = "p_ali"
  private seq = 0
  private readonly listeners = new Set<(e: LiveEvent) => void>()
  readonly people = new Map<string, Person>()
  readonly status = new Map<string, Status>()
  readonly groups = new Map<string, Group>()
  readonly sections = new Map<string, Section>()
  readonly rooms = new Map<string, Room>()
  readonly members: Array<GroupMember> = []
  readonly conversations = new Map<string, Conversation>()
  /** conversationId → memberId → lastReadSeq */
  readonly participants = new Map<string, Map<string, number>>()
  /** conversationId → memberId → deliveredSeq (read implies delivered). */
  readonly delivered = new Map<string, Map<string, number>>()
  /** messageId → memberId → when the mark first covered it; seeded marks have no entry. */
  private readonly markTimes = new Map<string, Map<string, { deliveredAt?: number; readAt?: number }>>()
  readonly messages = new Map<string, Array<Message>>()
  readonly sentByClientId = new Map<string, Message>()
  private readonly forwardedByClientId = new Map<string, ReadonlyArray<Message>>()
  /** reply id → quoted id; `replyTo` is computed on read, like the server, so edits and deletes show. */
  private readonly replyToIds = new Map<string, string>()
  /** Every pin, newest last: shared ones (`owner` null) and people's "for me only" ones. */
  readonly pinList: Array<{
    messageId: string
    conversationId: string
    threadRootId: string | null
    pinnedAt: number
    pinnedBy: string
    owner: string | null
  }> = []
  /** Messages I deleted only for me (server: message_hides). */
  readonly hidden = new Set<string>()
  /** `groupId personId` of whoever I added to a Group (server: group_members.added_by). */
  readonly putIn = new Set<string>()
  /** Chat requests whose one message was sent, and the ones I deleted (server: chat_requests). */
  private readonly requestSent = new Set<string>()
  private readonly requestDeleted = new Set<string>()
  /** Thread root → its newest reply's seq, and how far I read it (server: last_reply_seq, thread_reads). */
  private readonly lastReplySeq = new Map<string, number>()
  private readonly threadReads = new Map<string, number>()
  /** Thread roots I follow (server: thread_subscriptions). */
  private readonly following = new Set<string>()
  readonly inbox: Array<InboxItem> = []
  readonly connectors: Array<Connector> = []
  readonly projects = new Map<string, Array<T3Project>>()
  readonly bots = new Map<string, Bot>()
  readonly botStatus = new Map<string, BotStatus>()
  readonly approvals = new Map<string, Approval>()
  readonly rules: Array<ApprovalRule> = []
  readonly grants: Array<BotGrant> = []
  readonly requests: Array<BotRequest> = []
  readonly activity: Array<BotActivityItem> = []
  readonly invites = new Map<string, Invite>()
  readonly turns = new Map<string, Turn>()
  /** Uploads by media id; `url` is what an <img> loads (blob:, data: or a remote https image). */
  readonly media = new Map<string, { readonly media: Media; readonly url: string }>()
  /** Poll votes (message → member → option ids), closed polls and to-do marks, kept apart from `Message.content` like the server's tables. */
  private readonly votes = new Map<string, Map<string, Array<LocalId>>>()
  private readonly closedPolls = new Set<string>()
  private readonly marks = new Map<string, Array<TodoMark>>()
  /** My Contacts: person → my name for them (null: none) and when I added them. One-way, like the server's. */
  readonly contacts = new Map<string, { name: string | null; createdAt: number }>()
  /** The people I blocked, person → when, oldest first. */
  readonly blocked = new Map<string, number>()
  /** My privacy settings. */
  myPrivacy: PrivacySettings = DEFAULT_PRIVACY
  /**
   * What the simulated people have set (the server holds one row of rules for each person): the rules apply to me, the
   * only viewer. `theyHaveMe` are the people with me in their Contacts, `blockedMe` those who blocked me.
   */
  readonly theirPrivacy = new Map<string, Partial<PrivacySettings>>()
  readonly theyHaveMe = new Set<string>()
  readonly blockedMe = new Set<string>()
  /** When each person was last online (exact; what a viewer who is allowed sees). */
  readonly lastSeenAt = new Map<string, number>()
  /** Group and person photos, by id. */
  readonly photos = new Map<string, GroupPhoto>()
  /** Roles, overwrites and bans of every Group (SPEC permissions §A). */
  readonly roleBook: FakeRoleBook = new FakeRoleBook(this)
  /** Search in every chat, levels, thread mutes and personal invite links (fake/chats.ts). */
  readonly chats: FakeChats = new FakeChats(this)
  /** Adding people, invite links, deleted Groups, members page by page (fake/groupLife.ts). */
  readonly groupLife: FakeGroupLife = new FakeGroupLife(this)
  /** What I let Bots have of what I write (fake/consents.ts). */
  readonly consents: FakeConsents = new FakeConsents(this)
  /** Reports, decisions and my own suspension (fake/reports.ts). */
  readonly reports: FakeReports = new FakeReports(this)
  /** My chat folders, pins and muted chats. */
  readonly folders: FakeFolders = new FakeFolders(this)
  /** Proactive Bots: automations, runs, team runs, Connections, outside people (fake/agents.ts). */
  readonly agents: FakeAgents = new FakeAgents(this)
  /** Where Bots can be used (fake/botKinds.ts). */
  readonly kinds: FakeBotKinds = new FakeBotKinds(this)
  /** Bot templates and the gallery (fake/templates.ts). */
  readonly templates: FakeTemplates = new FakeTemplates(this)
  /** My status rules and places; they set my own status (fake/statusRules.ts). */
  readonly statusRules: FakeStatusRules = new FakeStatusRules(this)
  readonly push: FakePush = new FakePush(this)
  readonly trouble: FakeTrouble = new FakeTrouble()
  /** Sticker packs, and what is in my Stickers tab. */
  readonly stickers: FakeStickers = new FakeStickers(this)
  /** Channels, their Group links and my Feed prefs. */
  readonly channels: FakeChannels = new FakeChannels(this)
  /** The words and links no public place takes. */
  readonly filter: FakeFilter = new FakeFilter(this)
  /** Stories: rings, viewers, settings (fake/stories.ts). */
  readonly storyBook: FakeStories = new FakeStories(this)
  /** Bot summaries: readings, private messages, their settings (fake/summaries.ts). */
  readonly summaries: FakeSummaries
  /** A workspace's other Groups, for its admins (fake/company.ts). */
  readonly company: FakeCompany
  /** My signed-in sessions; the first is this browser. */
  sessions: Array<SessionInfo> = []
  password = "password"
  /** The simulated server's rules (`?fake=1&workspace`). */
  get serverRules(): ServerRules {
    return this.options.rules ?? OPEN_RULES
  }
  /** I agreed to the simulated server's policies. */
  agreed: boolean
  /** Who runs it (`?fake=1&policies`), as `Policies` on the server says it. */
  get about(): Omit<ServerInfo, "app" | "name" | "rules" | "needsSetup"> {
    const p = this.options.policies
    const accountDeletion = this.options.keepsAccounts !== true
    return p
      ? {
          operator: p.operator,
          contact: p.contact,
          privacyUrl: p.privacyUrl ?? `${p.site}/privacy`,
          termsUrl: p.termsUrl ?? `${p.site}/terms`,
          policiesVersion: this.policiesVersion,
          policyNotice: this.policyNotice,
          safety: false,
          accountDeletion,
        }
      : {
          operator: null,
          contact: null,
          privacyUrl: null,
          termsUrl: null,
          policiesVersion: null,
          policyNotice: null,
          safety: false,
          accountDeletion,
        }
  }
  /** Raise it to play new policies. */
  policiesVersion = "1.1"
  /** The change its owner announced, while that is ahead. */
  get policyNotice() {
    return noticeAhead(this.options.policyNotice ?? null, this.now())
  }
  agree(version: string) {
    if (version !== this.policiesVersion)
      throw new FakeError("Invalid", FAILURES["policies-changed"], "policies-changed")
    this.agreed = true
    return this.myServer()
  }
  /** Nobody posts before they agree. */
  requireAgreed() {
    if (!this.agreed) throw new FakeError("Forbidden", FAILURES["agree-first"], "agree-first")
  }
  /** What I may do there: I own the demo server. */
  myServer(): MyServer {
    const r = this.serverRules
    return {
      owner: this.options.owner !== false,
      admin: this.options.owner !== false,
      canCreateGroups: r.createGroups === "everyone" || (r.createGroups === "owner" && this.options.owner !== false),
      canCreateBots: r.createBots !== "off",
      homeGroupId: r.mode === "workspace" ? ([...this.groups.keys()][0] as GroupId) : null,
      agreed: this.agreed,
    }
  }
  /** Speed of simulated people and Bots; tests can set it to 0. */
  delay = 1

  /** `photoBucket: false` simulates a server without S3_* (setPhoto is Invalid). */
  constructor(
    readonly now: () => number = Date.now,
    readonly options: {
      readonly photoBucket?: boolean
      readonly rules?: ServerRules
      readonly serverName?: string
      /** Start on the auth screens instead of signed in. */
      readonly signedOut?: boolean
      /** How full the chat list is: `many` adds 1,200 chats, `long` one with a very long name, `one` and `none` leave that. */
      readonly chats?: "many" | "long" | "one" | "none"
      /** A Group with 1,248 Members and 100 Rooms (./groups.ts). */
      readonly big?: boolean
      /** My Groups belong to someone else, and I hold no role in them. */
      readonly member?: boolean
      /** The server waits for its owner; any setup code but "wrong" is right. */
      readonly needsSetup?: boolean
      /** A Chat with Zahraa of this many messages, the last 40 unread. */
      readonly longChat?: number
      /** `false`: a server without push keys. */
      readonly push?: boolean
      /** Who runs the server and its policies; left out, it has none. */
      readonly policies?: PolicyFacts
      readonly policyNotice?: PolicyNotice
      /** My account is from before the policies: I have to agree to them. */
      readonly mustAgree?: boolean
      /** `false`: somebody else runs the server. */
      readonly owner?: boolean
      /** `none`: nobody answers reports here; `suspended`: my account is; `empty`: no reports yet. */
      readonly reports?: "none" | "suspended" | "empty"
      /** This many people I blocked, for long lists. */
      readonly blocked?: number
      /** Signed in as an account made a moment ago: nobody and nothing in it yet. */
      readonly fresh?: boolean
      /** The server doesn't answer: every call before sign-in fails. */
      readonly down?: boolean
      /** A server from before people could delete their account. */
      readonly keepsAccounts?: boolean
    } = {},
  ) {
    this.agreed = options.mustAgree !== true
    this.seed()
    if (options.longChat) this.seedLongChat(options.longChat)
    if (options.big) seedBigGroup(this)
    if (options.member) beMember(this)
    if (this.serverRules.mode === "workspace" && this.serverRules.createGroups === "off") this.keepHomeGroup()
    // Invites to try: /join/welcome and /u/hussein work; /join/ended-one, /join/used-up and /join/stopped-one don't.
    if (options.signedOut || options.fresh) {
      const invite = this.createInvite([...this.groups.keys()][0]!, 7 * DAY, null)
      this.invites.set("welcome", { ...invite, code: "welcome" })
      this.invites.set("ended-one", { ...invite, code: "ended-one", expiresAt: now() - DAY })
      this.invites.set("used-up", { ...invite, code: "used-up", maxUses: 1, uses: 1 })
      this.invites.set("stopped-one", { ...invite, code: "stopped-one" })
      this.groupLife.stopInvite(invite.groupId, "stopped-one")
    }
    this.channels.seed()
    this.seedFolders()
    if (options.chats === "many") this.seedMany(1200)
    if (options.chats === "long") this.seedLong()
    this.agents.seed()
    this.templates.seed()
    this.company = new FakeCompany(this)
    this.summaries = new FakeSummaries(this)
    this.summaries.seed()
    this.sessions = [
      { id: id("ses_this"), device: "This browser", createdAt: now(), expiresAt: now() + 30 * DAY, current: true },
      ...[
        ["Chrome on Windows", 24],
        ["Firefox on Linux", 70],
      ].map(([device, days], i) => ({
        id: id<SessionInfo["id"]>(`ses_${i}`),
        device: device as string,
        createdAt: now() - Number(days) * DAY,
        expiresAt: now() + 30 * DAY,
        current: false,
      })),
    ]
    this.push.seed()
    this.reports.seed()
    for (let i = 0; i < (options.blocked ?? 0); i++) this.addStranger(i)
    if (options.fresh) this.newAccount({ displayName: "Lina Haddad" })
  }

  /** What I own: with others in it, or with nobody else. A workspace's Group is always handed over. */
  deletionPlan(): DeletionPlan {
    const people = (ids: Iterable<string>) => [...ids].some((m) => m.startsWith("p_") && m !== this.meId)
    const owned = [
      ...[...this.groups.values()]
        .filter((g) => g.ownerId === this.meId)
        .map((g) => ({
          place: { kind: "group" as const, id: g.id as string, name: g.name },
          others:
            this.serverRules.mode === "workspace" ||
            people(this.members.filter((m) => m.groupId === g.id).map((m) => m.memberId)),
        })),
      ...[...this.channels.channels.values()]
        .filter((c) => this.channels.members.get(c.id)?.get(this.meId)?.role === "owner")
        .map((c) => ({
          place: { kind: "channel" as const, id: c.id as string, name: c.name },
          others: people(this.channels.members.get(c.id)!.keys()),
        })),
    ]
    return {
      handOver: owned.filter((o) => o.others).map((o) => o.place),
      goes: owned.filter((o) => !o.others).map((o) => o.place),
    }
  }

  /** Somebody else deletes their account while I look; from the console: `nawahFake.deletePerson("p_hussein")`. */
  deletePerson(personId: string) {
    const was = this.people.get(personId)!
    const person: Person = {
      ...was,
      handle: DELETED_HANDLE,
      displayName: DELETED_NAME,
      avatarColor: "#8e8e93",
      photoUpdatedAt: null,
      createdAt: 0,
      contact: null,
      deleted: true,
    }
    this.people.set(personId, person)
    this.status.set(personId, {
      ...this.status.get(personId)!,
      presence: "offline",
      dnd: false,
      custom: null,
      lastSeen: null,
    })
    for (const [k, list] of this.messages)
      this.messages.set(
        k,
        list.map((m) =>
          m.authorId === (personId as string) && m.channelId === null
            ? { ...m, body: "", content: null, story: null, deletedAt: this.now() }
            : m,
        ),
      )
    this.emit({ _tag: "PersonChanged", person })
  }

  /** Somebody made up whom I blocked. */
  private addStranger(i: number) {
    const p: Person = {
      id: id(`p_stranger${i}`),
      handle: `stranger_${i}`,
      displayName: `Stranger ${i}`,
      avatarColor: "#707579",
      photoUpdatedAt: null,
      createdAt: this.now(),
      contact: null,
      deleted: false,
    }
    this.people.set(p.id, p)
    this.status.set(p.id, {
      personId: p.id,
      presence: "offline",
      dnd: false,
      dndUntil: null,
      custom: null,
      lastSeen: null,
    })
    this.blocked.set(p.id, this.now() - i)
  }

  /** Someone signs up: from now on "me" is them, with nothing of Ali's. The people, Groups and invites are still there. */
  newAccount(o: { readonly displayName: string; readonly handle?: string }): Person {
    const person: Person = {
      ...this.people.get(this.meId)!,
      id: id("p_new"),
      handle: (o.handle ?? "lina_h") as Person["handle"],
      displayName: o.displayName,
      photoUpdatedAt: null,
    }
    this.meId = person.id
    this.people.set(person.id, person)
    this.status.set(person.id, {
      personId: person.id,
      presence: "online",
      dnd: false,
      dndUntil: null,
      custom: null,
      lastSeen: null,
    })
    this.contacts.clear()
    this.blocked.clear()
    this.inbox.length = 0
    this.approvals.clear()
    Object.assign(this.folders, { folders: [], pinned: [] })
    this.push.devices = []
    return person
  }

  /** A workspace without other Groups shows its main one: the others, their rooms and what was said there are gone, as the server hides them. */
  private keepHomeGroup() {
    const home = this.myServer().homeGroupId
    for (const g of this.groups.keys()) if (g !== home) this.groups.delete(g)
    const members = this.members.splice(0)
    this.members.push(...members.filter((m) => m.groupId === home))
    for (const r of this.rooms.values()) {
      if (r.groupId === home) continue
      this.rooms.delete(r.id)
      this.conversations.delete(r.conversationId)
      this.participants.delete(r.conversationId)
      this.messages.delete(r.conversationId)
    }
    const inbox = this.inbox.splice(0)
    this.inbox.push(...inbox.filter((i) => i.conversationId === null || this.conversations.has(i.conversationId)))
  }

  // ---- plumbing ------------------------------------------------------------

  /** The same on each load of the page, so an address, or what this device keeps for a chat, still means it. */
  nextId(prefix: string) {
    this.seq += 1
    return `${prefix}_${this.seq.toString(36)}${((this.seq * 7919) % 1e6).toString(36)}`
  }

  /** Whether the app reaches the server; `nawahFake.setOnline(false)` pulls the plug. */
  online = true
  /** The messages of a chat come only once this resolves: to look at a chat while it loads. */
  hold: Promise<void> | null = null
  private readonly plugs = new Set<(online: boolean) => void>()
  setOnline(online: boolean) {
    this.online = online
    for (const f of this.plugs) f(online)
  }
  onPlug(f: (online: boolean) => void) {
    this.plugs.add(f)
    return () => this.plugs.delete(f)
  }

  listen(f: (e: LiveEvent) => void) {
    this.listeners.add(f)
    return () => this.listeners.delete(f)
  }

  emit(e: LiveEvent) {
    if (e._tag === "MessageUpserted" && this.hidden.has(e.message.id) && !e.message.hidden) return
    if (e._tag === "MessageUpserted" && !e.message.hidden) e = { ...e, message: this.read(e.message) }
    for (const f of this.listeners) f(e)
  }

  private later(ms: number, f: () => void) {
    return setTimeout(f, ms * this.delay)
  }

  /** I may see this person's `key` as it is (the server's `Privacy.canSee`, with me as the viewer). */
  canSee(target: string, key: PrivacyKey): boolean {
    if (target === this.meId) return true
    if (this.blockedMe.has(target)) return false
    // Someone I asked to chat with shows me no presence until they accept.
    if (key === "lastSeen" && [...this.conversations.values()].some((c) => c.request?.to === target)) return false
    // Reciprocity: hiding my last seen from everybody leaves me only rounded times.
    if (key === "lastSeen" && this.myPrivacy.lastSeen.base === "nobody" && this.myPrivacy.lastSeen.allow.length === 0)
      return false
    const rule = this.theirPrivacy.get(target)?.[key] ?? DEFAULT_PRIVACY_RULE
    return ruleAllows(rule, this.meId, this.theyHaveMe.has(target))
  }

  /** A status as I may see it: exact for who lets me in; offline, no custom status and a rounded time for everyone else. */
  private statusView(personId: string): Status {
    const raw = this.status.get(personId)!
    const seen = this.lastSeenAt.get(personId)
    const online = raw.presence !== "offline"
    if (this.canSee(personId, "lastSeen"))
      return { ...raw, lastSeen: !online && seen !== undefined ? { at: seen } : null }
    return {
      ...raw,
      presence: "offline",
      dnd: false,
      custom: null,
      lastSeen: online
        ? { approx: "recently" }
        : seen === undefined
          ? null
          : { approx: roundLastSeen(seen, this.now()) },
    }
  }

  personWithStatus(personId: string): PersonWithStatus {
    const person = this.people.get(personId)
    if (!person) throw new FakeError("NotFound", `person ${personId}`)
    const contact = this.contacts.get(personId)
    return {
      person: {
        ...person,
        photoUpdatedAt: this.canSee(personId, "photo") ? person.photoUpdatedAt : null,
        contact: contact ? { name: contact.name } : null,
      },
      status: this.statusView(personId),
    }
  }

  private botWithStatus(botId: string) {
    const bot = this.bots.get(botId)!
    return { bot, status: this.botStatus.get(botId)! }
  }

  private conversation(conversationId: string) {
    const c = this.conversations.get(conversationId)
    if (!c) throw new FakeError("NotFound", `conversation ${conversationId}`)
    const parts = this.participants.get(conversationId)
    // A channel reads without subscribing (public, or linked into a Group of mine): my read mark starts at its end.
    if (c.kind === "channel" && parts && !parts.has(this.meId) && this.channels.canReadConversation(c))
      parts.set(this.meId, this.messages.get(conversationId)?.at(-1)?.seq ?? 0)
    if (!parts?.has(this.meId)) throw new FakeError("Forbidden", "You are not in this conversation")
    return c
  }

  /** These people and Bots, once each, as I may see them; ids of anything else are left out. */
  membersNamed(memberIds: ReadonlyArray<string>): ConversationMembers {
    const ids = [...new Set(memberIds)]
    return {
      people: ids.filter((m) => this.people.has(m)).map((m) => this.personWithStatus(m)),
      bots: ids.filter((m) => this.bots.has(m)).map((m) => this.botWithStatus(m)),
      guests: [],
      former: [],
    }
  }

  private membersOf(conversationId: string): ConversationMembers {
    const all = [...(this.participants.get(conversationId)?.keys() ?? [])]
    const ids = all.length > MEMBER_CAP ? all.sort().slice(0, MEMBER_CAP) : all
    return {
      people: ids.filter((m) => m.startsWith("p_")).map((m) => this.personWithStatus(m)),
      bots: ids.filter((m) => m.startsWith("b_") && this.bots.has(m)).map((m) => this.botWithStatus(m)),
      // Bots that wrote here without being members: guests.
      guests: [...new Set((this.messages.get(conversationId) ?? []).map((m) => m.authorId as string))]
        .filter((m) => this.bots.has(m) && !all.includes(m))
        .map((m) => this.botWithStatus(m)),
      // People who wrote here and have since left or been removed.
      former: [...new Set((this.messages.get(conversationId) ?? []).map((m) => m.authorId as string))]
        .filter((m) => m.startsWith("p_") && !all.includes(m) && this.people.has(m))
        .map((m) => this.personWithStatus(m)),
    }
  }

  private mainFlow(conversationId: string) {
    return (this.messages.get(conversationId) ?? []).filter(
      (m) => (m.threadRootId === null || m.alsoSentToRoom) && !this.hidden.has(m.id),
    )
  }

  private unreadOf(conversationId: string) {
    const last = this.participants.get(conversationId)?.get(this.meId) ?? 0
    const unread = this.mainFlow(conversationId).filter(
      (m) => m.seq > last && m.authorId !== this.meId && m.kind !== "bot-step" && m.ref !== GROUP_EVENT_REF,
    )
    return {
      unread: unread.length > 0,
      mentioned: unread.some((m) => m.mentions.some((x) => x.memberId === this.meId)),
    }
  }

  homeRows(): Array<HomeRow> {
    const rows: Array<HomeRow> = []
    for (const c of this.conversations.values()) {
      if (c.kind === "room" || c.kind === "channel" || !this.participants.get(c.id)?.has(this.meId)) continue
      // A request shows once it has its message, until I delete it.
      if (this.requestDeleted.has(c.id) || (c.request?.to === this.meId && !this.requestSent.has(c.id))) continue
      const all = this.membersOf(c.id)
      const members = { ...all, people: all.people.filter((p) => p.person.id !== this.meId) }
      const flow = this.mainFlow(c.id)
      rows.push({
        type: "conversation",
        conversation: c,
        members,
        lastMessage: flow.length ? this.read(flow.at(-1)!) : null,
        ...this.unreadOf(c.id),
        mutedUntil: this.folders.mutedUntil({ _tag: "Conversation", id: c.id }),
        level: this.chats.levelOf(c.id),
      })
    }
    for (const g of this.groups.values()) {
      if (!this.members.some((m) => m.groupId === g.id && m.memberId === this.meId)) continue
      rows.push(this.groupRow(g))
    }
    const sorted = rows.sort((a, b) => activity(b) - activity(a))
    return this.options.chats === "none" ? [] : this.options.chats === "one" ? sorted.slice(0, 1) : sorted
  }

  private groupRow(g: Group): HomeRow {
    const rooms = [...this.rooms.values()].filter((r) => r.groupId === g.id)
    const states = rooms.map((r) => this.unreadOf(r.conversationId))
    const last = Math.max(g.createdAt, ...rooms.flatMap((r) => this.mainFlow(r.conversationId).map((m) => m.createdAt)))
    return {
      type: "group",
      group: g,
      unreadRooms: states.filter((s) => s.unread).length,
      mentioned: states.some((s) => s.mentioned),
      singleRoomConversationId: rooms.length === 1 ? rooms[0]!.conversationId : null,
      lastActivityAt: last,
      mutedUntil: this.folders.mutedUntil({ _tag: "Group", id: g.id }),
      level: this.chats.own({ _tag: "Group", id: g.id }) ?? "all",
      badgeRooms: rooms.filter((r, i) => this.chats.countsRoom(r.conversationId, states[i]!)).length,
      roomNotify: rooms
        .map((r) => this.chats.roomNotify(r.conversationId))
        .filter((r) => r.level !== null || r.mutedUntil !== null),
    }
  }

  /** The home row of a chat or Group changed for me (muted, say). */
  emitHomeRow(chat: { readonly _tag: "Conversation" | "Group"; readonly id: string }) {
    if (chat._tag === "Group") {
      const g = this.groups.get(chat.id)
      if (g) this.emit({ _tag: "HomeRowUpserted", row: this.groupRow(g) })
    } else this.emitHomeFor(chat.id)
  }

  /** A person I have a chat with, whose last message is this old. */
  private addChat(key: string, name: string, body: string, minutes: number) {
    const color = ["#2a7cab", "#c04a68", "#1c8274", "#b0602a", "#6a5fdb"][key.length % 5]!
    const like = this.people.get("p_hussein")!
    this.people.set(key, { ...like, id: id(key), handle: key, displayName: name, avatarColor: color })
    this.status.set(key, this.status.get("p_hussein")!)
    // Not through `openChat`: it tells the whole list of each new chat, and asks a stranger first.
    const chat = this.addConversation("chat")
    this.participants.get(chat.id)!.set(this.meId, 0).set(key, 0)
    this.insertMessage({ conversationId: chat.id, authorId: key, body, createdAt: this.now() - minutes * 60_000 })
    // Old news: read.
    if (minutes % 9 !== 0) this.participants.get(chat.id)?.set(this.meId, Number.MAX_SAFE_INTEGER)
  }
  private seedMany(count: number) {
    const said = [
      "See you there 👍",
      "Found it, thanks",
      "Who brings the tent?",
      "شكرًا، بقراها الليلة",
      "The numbers are in",
    ]
    for (let i = 0; i < count; i++)
      this.addChat(`p_many_${i}`, `Person ${i + 1}`, said[i % said.length]!, 2000 + i * 37)
  }
  private seedLong() {
    this.addChat(
      "p_long",
      "Abdulrahman Alexander Konstantinopoulos-Featherstonehaugh of the Saturday Book Club",
      "https://example.com/a/very/long/address/that/does/not/break/anywhere/at/all?with=many&other=parts",
      1,
    )
  }

  /** Two folders, a pin and a muted Group, so fake mode shows the folder bar. */
  private seedFolders() {
    const chatWith = (personId: string) =>
      [...this.conversations.values()].find((c) => c.kind === "chat" && this.participants.get(c.id)?.has(personId))?.id
    const hussein = chatWith("p_hussein")
    const mama = chatWith("p_mama")
    const conv = (id: string | undefined) => (id ? [{ _tag: "Conversation" as const, id: id as never }] : [])
    const group = (id: string) => (this.groups.has(id) ? [{ _tag: "Group" as const, id: id as never }] : [])
    const none = { contacts: false, nonContacts: false, groups: false, bots: false, channels: false }
    this.folders.folders = [
      {
        id: "fo_work" as never,
        name: "Work",
        emoji: "💼",
        types: { ...none, bots: true },
        include: [...group("g_team"), ...conv(hussein)],
        exclude: [],
        excludeRead: false,
        excludeMuted: false,
        pinned: group("g_team"),
        channels: [],
      },
      {
        id: "fo_family" as never,
        name: "Family",
        emoji: "🏠",
        types: none,
        include: [...group("g_family"), ...conv(mama), ...group("g_trip")],
        exclude: [],
        excludeRead: false,
        excludeMuted: false,
        pinned: [],
        channels: [],
      },
      {
        // Channels only: a Feed tab, and in Chats the ones set to Chats or Both.
        id: "fo_tech" as never,
        name: "Tech",
        emoji: "🧪",
        types: none,
        include: [],
        exclude: [],
        excludeRead: false,
        excludeMuted: false,
        pinned: [],
        channels: [
          { channelId: "ch_tech" as never, topicIds: null },
          { channelId: "ch_dev" as never, topicIds: ["releases", "tips"] },
        ],
      },
    ]
    this.folders.pinned = conv(mama)
    if (this.groups.has("g_trip")) this.folders.muted.set("g:g_trip", 8_640_000_000_000_000)
  }

  private emitHomeFor(conversationId: string) {
    const c = this.conversations.get(conversationId)
    if (!c) return
    if (c.kind === "room") {
      const g = this.groups.get(c.groupId!)
      if (g) this.emit({ _tag: "HomeRowUpserted", row: this.groupRow(g) })
      return
    }
    const row = this.homeRows().find((r) => r.type === "conversation" && r.conversation.id === conversationId)
    if (row) this.emit({ _tag: "HomeRowUpserted", row })
  }

  // ---- messages ------------------------------------------------------------

  insertMessage(input: {
    conversationId: string
    authorId: string
    body: string
    kind?: MessageKind
    threadRootId?: string | null
    alsoSentToRoom?: boolean
    botTurnId?: string | null
    ref?: string | null
    streaming?: boolean
    createdAt?: number
    content?: Content | null
    deciderId?: string | null
    story?: StoryRef | null
    stickers?: ReadonlyArray<MessageSticker>
  }): Message {
    const list = this.messages.get(input.conversationId) ?? []
    this.messages.set(input.conversationId, list)
    const mentions = findMentionTokens(input.body).flatMap((t) => {
      const member = this.memberByHandle(t.handle)
      return member
        ? [{ memberId: id<Message["mentions"][number]["memberId"]>(member), start: t.start, end: t.end }]
        : []
    })
    const message: Message = {
      ...MESSAGE_AGENT_DEFAULTS,
      id: id(this.nextId("m")),
      conversationId: id(input.conversationId),
      seq: (list.at(-1)?.seq ?? 0) + 1,
      authorId: id(input.authorId),
      kind: input.kind ?? "text",
      body: input.body,
      threadRootId: id(input.threadRootId ?? null),
      alsoSentToRoom: input.alsoSentToRoom ?? false,
      replyTo: null,
      forwardedFromName: null,
      deciderId: id(input.deciderId ?? null),
      mentions,
      stickers: input.stickers ?? [],
      reactions: [],
      replyCount: 0,
      lastReplyAt: null,
      threadTitle: null,
      tags: [],
      channelId: null,
      signature: null,
      views: null,
      threadClosedAt: null,
      threadClosedBy: null,
      botTurnId: id(input.botTurnId ?? null),
      ref: input.ref ?? null,
      streaming: input.streaming ?? false,
      content: input.content ?? null,
      story: input.story ?? null,
      editedAt: null,
      deletedAt: null,
      createdAt: input.createdAt ?? this.now(),
      pinnedAt: null,
      pinnedBy: null,
      linkPreview: null,
      // shortcut: the fake can't fetch, so a remote image in a page stays missing.
      pageImages: [],
    }
    list.push(message)
    if (message.threadRootId) {
      const root = this.find(message.threadRootId)
      if (root && message.kind !== "bot-step") {
        this.lastReplySeq.set(root.id, message.seq)
        if (message.authorId === this.meId) this.threadReads.set(root.id, message.seq)
        // Discord-style: replying, being @mentioned in a reply, or my message starting the thread follows it.
        if (
          message.authorId === this.meId ||
          message.mentions.some((x) => x.memberId === this.meId) ||
          (root.lastReplyAt === null && root.authorId === this.meId)
        )
          this.follow(root, true)
        // A person's reply reopens a closed thread; a Bot keeps working in it as is.
        const person = message.authorId.startsWith("p_")
        this.replace({
          ...root,
          replyCount: root.replyCount + 1,
          lastReplyAt: message.createdAt,
          ...(person ? { threadClosedAt: null, threadClosedBy: null } : {}),
        })
      }
    }
    return message
  }

  private memberByHandle(handle: string) {
    for (const p of this.people.values()) if (p.handle === handle) return p.id as string
    for (const b of this.bots.values()) if (b.handle === handle) return b.id as string
    return null
  }

  /** The message as a reader gets it: `replyTo` from the quoted message as it is now. */
  read(m: Message): Message {
    const quotedId = this.replyToIds.get(m.id)
    const q = quotedId ? this.find(quotedId) : null
    // The shared pin only; a pin for me only never shows on the message.
    const shared = this.pinList.find((p) => p.messageId === m.id && p.owner === null)
    const gone = q !== null && (q.deletedAt !== null || this.hidden.has(q.id))
    const hiddenReplies = m.replyCount
      ? (this.messages.get(m.conversationId) ?? []).filter(
          (r) => r.threadRootId === m.id && this.hidden.has(r.id) && r.deletedAt === null && r.ref !== GROUP_EVENT_REF,
        ).length
      : 0
    return {
      ...this.channels.mask(m),
      replyCount: Math.max(0, m.replyCount - hiddenReplies),
      ...this.maskPinned(m),
      pinnedAt: shared?.pinnedAt ?? null,
      pinnedBy: shared ? id<Message["authorId"]>(shared.pinnedBy) : null,
      ...(m.content ? { content: this.project(m.id, m.content) } : {}),
      ...(m.story ? { story: this.storyBook.project(m.story) } : {}),
      replyTo: q && {
        id: q.id,
        authorId: q.authorId,
        excerpt: gone ? "" : messageText(q).slice(0, REPLY_EXCERPT),
        deleted: gone,
      },
    }
  }

  /** A pin notice about a message I hid says nothing of it. */
  private maskPinned(m: Message): Partial<Message> {
    if (m.ref !== GROUP_EVENT_REF || m.body === "") return {}
    const event = JSON.parse(m.body) as GroupEvent
    return event.type === "pinned" && this.hidden.has(event.message)
      ? { body: JSON.stringify({ ...event, excerpt: "" }) }
      : {}
  }

  /** A poll's tallies and my votes, or a to-do list's marks, as I read them now. */
  private project(messageId: string, c: Content): Content {
    if (c._tag === "poll") {
      const votes = this.votes.get(messageId) ?? new Map<string, Array<LocalId>>()
      return {
        ...c,
        tallies: c.poll.options.map((o) => {
          const by = [...votes].filter(([, ids]) => ids.includes(o.id)).map(([member]) => id<never>(member))
          return { optionId: o.id, count: by.length, memberIds: c.poll.anonymous ? [] : by }
        }),
        voters: votes.size,
        mine: votes.get(this.meId) ?? [],
        closed: this.closedPolls.has(messageId),
      }
    }
    return c._tag === "todo" ? { ...c, done: this.marks.get(messageId) ?? [] } : c
  }

  /** A file the fake keeps; `kind` follows the type like the server's, `size` is checked against MAX_MEDIA_BYTES. */
  addMedia(meta: MediaUpload, contentType: string, size: number, url: string): Media {
    if (size > MAX_MEDIA_BYTES) throw new FakeError("Invalid", "This file is too big")
    const kind =
      meta.kind ??
      (contentType.startsWith("image/")
        ? "image"
        : contentType.startsWith("video/")
          ? "video"
          : contentType.startsWith("audio/")
            ? "audio"
            : "file")
    const media: Media = {
      id: id(`md_${uuid()}`),
      kind,
      contentType,
      name: meta.name,
      size,
      width: meta.width ?? null,
      height: meta.height ?? null,
      durationMs: meta.durationMs ?? null,
      waveform: meta.waveform ?? null,
    }
    this.media.set(media.id, { media, url })
    return media
  }

  /** The send rules of the server's `content` handling: known uploads, no mixed albums, a usable contact, unique ids. */
  resolve(c: NewContent): Content {
    switch (c._tag) {
      case "media": {
        const items = c.items.map((ref) => {
          // shortcut: the fake can't fetch a URL, so a remote image is shown from its own address.
          if (ref._tag === "url")
            return this.addMedia({ name: ref.url.split("/").pop() || "image", kind: "image" }, "image/jpeg", 0, ref.url)
          const found = this.media.get(ref.mediaId)
          if (!found) throw new FakeError("Invalid", "Unknown upload")
          return found.media
        })
        const visual = items.map((i) => i.kind === "image" || i.kind === "video")
        if (items.some((i) => i.kind === "voice") && items.length > 1)
          throw new FakeError("Invalid", "A voice message is sent alone")
        if (visual.some(Boolean) && !visual.every(Boolean))
          throw new FakeError("Invalid", "Photos and videos can't be sent with files")
        return { _tag: "media", items }
      }
      case "contact":
        if (!c.contact.phone && !c.contact.email && !c.contact.memberId)
          throw new FakeError("Invalid", "A contact needs a phone, an email or a member")
        return c
      case "poll":
        if (!unique(c.poll.options.map((o) => o.id))) throw new FakeError("Invalid", "Poll options need unique ids")
        return { _tag: "poll", poll: c.poll, tallies: [], voters: 0, mine: [], closed: false }
      case "todo":
        if (!unique(c.todo.items.map((i) => i.id))) throw new FakeError("Invalid", "To-do items need unique ids")
        return { _tag: "todo", todo: c.todo, done: [] }
      default:
        return c
    }
  }

  find(messageId: string) {
    for (const list of this.messages.values()) {
      const m = list.find((x) => x.id === messageId)
      if (m) return m
    }
    return null
  }

  replace(message: Message) {
    const list = this.messages.get(message.conversationId)!
    const at = list.findIndex((m) => m.id === message.id)
    list[at] = message
    this.emit({ _tag: "MessageUpserted", message })
    return this.read(message)
  }

  publish(message: Message) {
    this.emit({ _tag: "MessageUpserted", message })
    if (message.threadRootId) {
      const root = this.find(message.threadRootId)
      if (root) this.emit({ _tag: "MessageUpserted", message: root })
    }
    this.emitHomeFor(message.conversationId)
    if (message.authorId === this.meId || message.kind === "bot-step") return
    // One item for me: a mention wins over a reply (to my thread or quoting me).
    if (message.mentions.some((m) => m.memberId === this.meId)) {
      this.addInbox({ kind: "mention", actorId: message.authorId, message })
      return
    }
    const root = message.threadRootId ? this.find(message.threadRootId) : null
    const quotedId = this.replyToIds.get(message.id)
    const quoted = quotedId ? this.find(quotedId) : null
    if (root?.authorId === this.meId || quoted?.authorId === this.meId) {
      this.addInbox({ kind: "reply", actorId: message.authorId, message })
    }
  }

  addInbox(input: {
    kind: InboxItem["kind"]
    pin?: boolean
    notice?: ReportNotice
    caseId?: string
    actorId: string
    message?: Message
    approval?: Approval
  }) {
    // A mention, reply or pin by someone I blocked never gets here.
    if (this.blocked.has(input.actorId)) return
    const item: InboxItem = {
      id: id(this.nextId("i")),
      personId: id(this.meId),
      kind: input.kind,
      actorId: id(input.actorId),
      conversationId: input.message?.conversationId ?? input.approval?.conversationId ?? null,
      messageId: input.message?.id ?? null,
      approvalId: input.approval?.id ?? null,
      requestId: null,
      groupId: null,
      pin: input.pin ?? false,
      notice: input.notice ?? null,
      caseId: input.caseId ?? null,
      preview: (input.message && messageText(input.message).slice(0, 140)) ?? input.approval?.summary ?? "",
      createdAt: this.now(),
      // Listed but not counted from a chat whose level is `nothing`, like the server's.
      readAt:
        input.kind !== "approval" && input.message && this.chats.levelOf(input.message.conversationId) === "nothing"
          ? this.now()
          : null,
    }
    this.inbox.unshift(item)
    this.emit({ _tag: "InboxCreated", item })
  }

  send(input: {
    conversationId: string
    body: string
    content?: NewContent | null | undefined
    clientId: string
    threadRootId: string | null
    alsoSentToRoom: boolean
    replyToId?: string | null | undefined
    post?: NewPost | null | undefined
    topicId?: string | null | undefined
    /** stories.reply and stories.react: the quoted story. */
    story?: StoryRef | null
    linkPreview?: LinkChoice | undefined
    /** In a Room with a Connection: "internal" is a note for members, never sent out. */
    visibility?: "all" | "internal" | undefined
    stickers?: ReadonlyArray<StickerSpan> | undefined
  }): Message {
    const first = this.sentByClientId.get(input.clientId)
    if (first) return this.read(first)
    const c = this.conversation(input.conversationId)
    if (c.kind === "chat" && this.chatBlocked(c.id)) throw new FakeError("Forbidden", "You can't message this person")
    if (c.request?.from === this.meId) {
      if (this.requestSent.has(c.id)) throw refuse("Forbidden", "chat-request-waiting")
      if (!this.canSee(c.request.to, "messages")) throw new FakeError("Forbidden", "You can't message this person")
    }
    if (input.body === "" && !input.content && !input.story?.reaction)
      throw new FakeError("Invalid", "Write something first")
    const room = c.roomId ? this.rooms.get(c.roomId) : undefined
    const toMainFlow = input.threadRootId === null || input.alsoSentToRoom
    if (room && toMainFlow && !this.roleBook.roomPermissions(room, this.meId).includes("SendMessages"))
      throw new FakeError("Forbidden", "You can't post in this room")
    const channel = c.kind === "channel" ? this.channels.byConversation(c.id) : null
    if (channel) {
      this.channels.checkSend(channel, input.threadRootId, input.topicId)
      this.filter.check(input.body, ...contentWords(input.content))
    } else if (input.topicId != null) throw new FakeError("Invalid", "Only a channel post has a topic")
    const post = input.post ?? null
    if (room?.kind === "forum" && input.threadRootId === null) {
      if (!post) throw new FakeError("Invalid", "A Post needs a title")
      this.checkPostTags(room, post.tagIds)
    } else if (post) throw new FakeError("Invalid", "Only a new Post in a forum room has a title")
    const content = input.content ? this.resolve(input.content) : null
    const stickers = this.stickers.resolve(input.body, input.stickers)
    const links = findLinks(input.body)
    if (input.linkPreview && !links.includes(input.linkPreview.url))
      throw new FakeError("Invalid", "The previewed link must be in the message")
    const previewUrl = input.linkPreview === undefined ? (links[0] ?? null) : (input.linkPreview?.url ?? null)
    if (input.threadRootId) {
      const root = this.find(input.threadRootId)
      if (!root || root.conversationId !== c.id) throw new FakeError("NotFound", "message")
      if (root.threadRootId !== null) throw new FakeError("Invalid", "Threads can't be nested")
    }
    if (input.replyToId) {
      const q = this.find(input.replyToId)
      if (!q || q.conversationId !== c.id) throw new FakeError("NotFound", "message")
      const sameFlow =
        input.threadRootId === null
          ? q.threadRootId === null || q.alsoSentToRoom
          : q.id === input.threadRootId || q.threadRootId === input.threadRootId
      if (!sameFlow) throw new FakeError("Invalid", "You can only reply to a message here")
      if (q.deletedAt !== null) throw new FakeError("Invalid", "This message was deleted")
    }
    const mentioned = findMentionTokens(input.body).flatMap((x) => this.memberByHandle(x.handle) ?? [])
    this.consents.require(
      [...(c.kind === "bot-chat" && c.botId ? [c.botId] : []), ...mentioned.filter((m) => this.bots.has(m))],
      c.groupId,
    )
    // Answering accepts.
    if (c.request?.to === this.meId) this.acceptRequest(c.id)
    if (c.request?.from === this.meId) this.requestSent.add(c.id)
    const message = this.insertMessage({
      ...input,
      content,
      stickers,
      authorId: this.meId,
      alsoSentToRoom: input.threadRootId !== null && input.alsoSentToRoom,
    })
    if (input.replyToId) this.replyToIds.set(message.id, input.replyToId)
    // A reply in an outside person's Thread goes out through its Connection, unless it's an internal note.
    if (input.visibility === "internal") Object.assign(message, { visibility: "internal" })
    else if (input.threadRootId) {
      const via = this.find(input.threadRootId)?.via ?? null
      if (via) Object.assign(message, { via })
    }
    // The server fills the preview in later; the fake has it at once.
    if (previewUrl !== null && content === null) Object.assign(message, { linkPreview: fakeLinkPreview(previewUrl) })
    if (post) {
      // A Post is a thread at once: listed by threads.inConversation with no replies yet.
      const titled = {
        ...message,
        threadTitle: post.title.trim(),
        tags: [...new Set(post.tagIds)],
        lastReplyAt: message.createdAt,
      }
      const list = this.messages.get(c.id)!
      list[list.findIndex((m) => m.id === message.id)] = titled
      Object.assign(message, titled)
      this.following.add(message.id)
    }
    if (channel) {
      const stamped = this.channels.stamp(channel, message, input.topicId, this.people.get(this.meId)!.displayName)
      const list = this.messages.get(c.id)!
      list[list.findIndex((m) => m.id === message.id)] = stamped
      Object.assign(message, stamped)
    }
    this.sentByClientId.set(input.clientId, message)
    this.participants.get(c.id)!.set(this.meId, message.seq)
    this.publish(message)
    if (channel) this.channels.changed(channel.id)
    else this.react(c, message)
    return this.read(message)
  }

  /** Either of us blocked the other person of this Chat. */
  private chatBlocked(conversationId: string) {
    const other = [...(this.participants.get(conversationId)?.keys() ?? [])].find((m) => m !== this.meId)
    return other !== undefined && (this.blocked.has(other) || this.blockedMe.has(other))
  }

  /** Telegram's Forward: copies into the target's main flow, labelled with the first author unless hidden. */
  forward(input: {
    messageIds: ReadonlyArray<string>
    toConversationId: string
    hideSender: boolean
    clientId: string
  }) {
    let target = this.conversation(input.toConversationId)
    const key = `${target.id}:${input.clientId}`
    const first = this.forwardedByClientId.get(key)
    if (first) return first.map((m) => this.read(this.find(m.id) ?? m))
    const sources = input.messageIds.map((messageId) => {
      const { m } = this.owned(messageId)
      if (m.deletedAt !== null) throw new FakeError("Invalid", "This message was deleted")
      if ((m.kind !== "text" && m.kind !== "bot-reply") || m.streaming)
        throw new FakeError("Invalid", "This message can't be forwarded")
      return m
    })
    if (target.kind === "bot-chat" && target.botId) this.consents.require([target.botId], null)
    if (target.request?.from === this.meId) {
      if (sources.length > 1 || this.requestSent.has(target.id)) throw refuse("Forbidden", "chat-request-waiting")
      this.requestSent.add(target.id)
    } else if (target.request) target = this.acceptRequest(target.id)
    const copies = sources.map((m) => {
      const copy = this.insertMessage({
        conversationId: target.id,
        authorId: this.meId,
        body: m.body,
        threadRootId: null,
        // A poll or to-do list is copied fresh: the copy has its own id, so no votes or marks come along.
        content: m.content ?? null,
        stickers: m.stickers,
      })
      // replace() pushes the labelled copy live; a copy mentions no one (the server's rule). An original author
      // whose "Forwards" privacy shuts me out is named, but not linked to.
      const origin = m.forwardedFrom ?? (m.forwardedFromName === null ? m.authorId : null)
      const unlinked =
        !input.hideSender &&
        origin !== null &&
        origin.startsWith("p_") &&
        origin !== this.meId &&
        !this.canSee(origin, "forwards")
      return this.replace({
        ...copy,
        mentions: [],
        forwardedFrom: input.hideSender || unlinked ? null : origin,
        forwardedFromName: unlinked
          ? (this.people.get(origin)?.displayName ?? null)
          : input.hideSender || origin !== null
            ? null
            : m.forwardedFromName,
      })
    })
    this.forwardedByClientId.set(key, copies)
    this.participants.get(target.id)!.set(this.meId, copies.at(-1)!.seq)
    this.emitHomeFor(target.id)
    return copies
  }

  /** What the simulated world does after I send something. */
  private react(c: Conversation, message: Message) {
    const parts = [...(this.participants.get(c.id)?.keys() ?? [])]
    const mentionedBots = message.mentions.map((m) => m.memberId as string).filter((m) => this.bots.has(m))
    const botId = c.kind === "bot-chat" ? c.botId : mentionedBots[0]
    if (botId && parts.includes(botId)) {
      this.startTurn(botId, c, message)
      return
    }
    // Whoever I asked to chat with reads it unseen, and takes their time (see `accepted`).
    if (c.request) return
    const other = parts.find((p) => p.startsWith("p_") && p !== this.meId && p !== "p_mama")
    const replier = other ?? parts.find((p) => p.startsWith("p_") && p !== this.meId)
    if (!replier) return
    const name = this.people.get(replier)!.displayName.split(" ")[0]
    // Every other person's app gets my message, then they read it: the checks turn.
    for (const p of parts.filter((p) => p.startsWith("p_") && p !== this.meId)) {
      this.later(500, () => this.setMark(c.id, p, "deliveredSeq", message.seq))
      this.later(1500, () => this.setMark(c.id, p, "readSeq", message.seq))
    }
    this.later(900, () =>
      this.emit({ _tag: "Typing", conversationId: c.id, threadRootId: null, memberId: id(replier) }),
    )
    this.later(2600, () => {
      const reply = this.insertMessage({
        conversationId: c.id,
        authorId: replier,
        body: cannedReply(message.body, name ?? "I"),
        threadRootId: message.threadRootId,
      })
      // A reply gets a reply: the answer quotes mine.
      if (this.replyToIds.has(message.id)) this.replyToIds.set(reply.id, message.id)
      this.publish(reply)
    })
  }

  // ---- bots ------------------------------------------------------------------

  private setBotStatus(botId: string, state: BotStatus["state"], detail: string | null) {
    const status: BotStatus = { botId: id(botId), state, detail }
    this.botStatus.set(botId, status)
    this.emit({ _tag: "BotStatusChanged", status })
  }

  private startTurn(botId: string, c: Conversation, trigger: Message) {
    // Its computer is off: the message waits, and no reply begins.
    if (this.botStatus.get(botId)?.state === "off") return
    const turnId = this.nextId("t")
    const single = this.bots.get(botId)?.chatMode === "single" && c.kind === "bot-chat"
    const rootId = single && trigger.threadRootId === null ? null : (trigger.threadRootId ?? trigger.id)
    const reply = this.insertMessage({
      conversationId: c.id,
      authorId: botId,
      body: "",
      kind: "bot-reply",
      threadRootId: rootId,
      botTurnId: turnId,
      streaming: true,
    })
    const turn: Turn = {
      id: turnId,
      botId,
      rootId,
      conversationId: c.id,
      replyId: reply.id,
      text: "",
      approvalId: null,
      todos: [],
      done: false,
      timers: [],
    }
    this.turns.set(turnId, turn)
    const at = (ms: number, f: () => void) => turn.timers.push(this.later(ms, () => !turn.done && f()))
    at(200, () => {
      this.setBotStatus(botId, "working", "Reading the code")
      this.publish(reply)
    })
    if (/\bask\b/i.test(trigger.body)) return this.askTurn(turn)
    const end = ENDS.find(([word]) => word.test(trigger.body))
    if (end) return this.brokenTurn(turn, end[1])
    if (/\blong\b/i.test(trigger.body)) return this.longTurn(turn)
    if (/\bthree\b/i.test(trigger.body)) return this.threeTurn(turn)
    if (/\b(page|html)\b/i.test(trigger.body)) return this.pageTurn(turn)
    const intro = `On it. ${trigger.body.replace(/@atlas\s*/i, "").trim() ? "Looking at your request now." : "What do you need?"} `
    words(intro).forEach((w, i) => at(400 + i * 90, () => this.stream(turn, w)))
    at(900, () =>
      this.step(turn, {
        kind: "search",
        title: "Searched the project for checkout tests",
        detail: "rg checkout apps/",
      }),
    )
    at(1500, () => this.step(turn, { kind: "file", title: "Read apps/web/src/checkout.test.ts", detail: null }))
    at(2100, () => this.requestApproval(turn, "command", "bun run test", "To see what the change broke"))
  }

  /** "ask me something": a to-do list, then a question, no text until it is answered. */
  private askTurn(turn: Turn) {
    const at = (ms: number, f: () => void) => turn.timers.push(this.later(ms, () => !turn.done && f()))
    turn.todos = ["Read the request", "Ask what you want", "Make the change", "Run the checks", "Write the answer"]
    at(300, () => this.todo(turn, 0))
    at(900, () => this.step(turn, { kind: "file", title: "Read apps/web/src/features/bot/view.ts", detail: null }))
    at(1200, () => this.todo(turn, 1))
    at(1800, () => this.askQuestions(turn))
  }

  /** "fail", "limit", "restart", "go offline": two steps, a few words, then the server's own line about the end. */
  private brokenTurn(turn: Turn, end: string) {
    const at = (ms: number, f: () => void) => turn.timers.push(this.later(ms, () => !turn.done && f()))
    at(400, () => this.step(turn, { kind: "search", title: "Searched the calendar", detail: null }))
    at(800, () => this.step(turn, { kind: "error", title: "Couldn't open a web page", detail: null }))
    if (!end.startsWith("Couldn't")) at(1000, () => this.stream(turn, "I looked at this week's calendar first."))
    at(1300, () => {
      this.finish(turn, end)
      if (end.includes("offline")) this.setBotStatus(turn.botId, "off", "off, messages wait")
    })
  }

  /** "long": 400 paragraphs, code and lists, as fast as a model writes. */
  private longTurn(turn: Turn) {
    const parts = Array.from({ length: 400 }, (_, i) =>
      i % 9 === 4
        ? `\`\`\`ts\nconst part${i} = read("notes/${i}.md")\n\nsave(part${i})\n\`\`\``
        : i % 7 === 3
          ? `- **${i}** is decided\n- the rest waits for Zahraa`
          : `Part ${i}: the login fix ships on Thursday, and two people are away next week, so the demo moves.`,
    )
    const pieces = words(parts.join("\n\n"))
    for (let i = 0; i * 12 < pieces.length; i++)
      turn.timers.push(
        this.later(300 + i * 40, () => !turn.done && this.stream(turn, pieces.slice(i * 12, i * 12 + 12).join(""))),
      )
    turn.timers.push(this.later(400 + (pieces.length / 12) * 40, () => !turn.done && this.finish(turn)))
  }

  /** "three": three Approvals at once. */
  private threeTurn(turn: Turn) {
    turn.timers.push(this.later(400, () => this.askThree(turn)))
  }

  private askThree(turn: Turn) {
    this.stream(turn, "I can do this in three steps. Each one waits for your OK.")
    this.requestApproval(turn, "command", "git push origin main", "To publish the news page")
    this.requestApproval(turn, "file_change", "news.md, index.md", "Adds week 52 to the news page")
    this.requestApproval(turn, "command", "bun run test --filter website", "To check that every page still opens")
  }

  /** "show me a page": a short reply, then an HTML page in the turn's flow (like T3's html_render). */
  private pageTurn(turn: Turn) {
    const at = (ms: number, f: () => void) => turn.timers.push(this.later(ms, () => !turn.done && f()))
    words("Here is the test report as a page.").forEach((w, i) => at(300 + i * 60, () => this.stream(turn, w)))
    at(900, () =>
      this.publish(
        this.insertMessage({
          conversationId: turn.conversationId,
          authorId: turn.botId,
          body: SAMPLE_PAGE,
          kind: "bot-html",
          ref: "Test report",
          threadRootId: turn.rootId,
          botTurnId: turn.id,
        }),
      ),
    )
    at(1100, () => this.finish(turn))
  }

  /** Emits the to-do list with the first `done` items completed and the next one running. */
  private todo(turn: Turn, done: number) {
    const items: Array<TodoItem> = turn.todos.map((text, i) => ({
      text,
      status: i < done ? "completed" : i === done ? "running" : "pending",
    }))
    this.emit({ _tag: "BotTodos", botId: id(turn.botId), turnId: id(turn.id), replyMessageId: id(turn.replyId), items })
  }

  private askQuestions(turn: Turn) {
    const questions: Array<Question> = [
      {
        id: "scope",
        header: "Scope",
        question: "Where should I make the change?",
        options: [
          { label: "Web only", description: "apps/web", value: "web" },
          { label: "Web and phone", description: "apps/web and apps/mobile", value: "both" },
        ],
        multiSelect: false,
        allowCustomAnswer: true,
      },
      {
        id: "checks",
        header: "Checks",
        question: "Which checks should I run after?",
        options: [
          { label: "Tests", description: "bun run test", value: "test" },
          { label: "Types", description: "bun run typecheck", value: "typecheck" },
          { label: "Lint", description: "bun run lint", value: null },
        ],
        multiSelect: true,
        allowCustomAnswer: false,
      },
    ]
    const approval: Approval = {
      id: id(this.nextId("a")),
      botId: id(turn.botId),
      turnId: id(turn.id),
      conversationId: id(turn.conversationId),
      t3RequestId: id(this.nextId("req")),
      tool: "question",
      summary: "Where should I make the change?",
      detail: null,
      questions,
      answers: null,
      state: "pending",
      decidedBy: null,
      decidedAt: null,
      createdAt: this.now(),
      reason: "question",
      similar: null,
      action: null,
      groupId: null,
    }
    turn.approvalId = approval.id
    this.approvals.set(approval.id, approval)
    const card = this.insertMessage({
      conversationId: turn.conversationId,
      authorId: turn.botId,
      body: "Asks a question",
      kind: "approval",
      ref: approval.id,
      threadRootId: turn.rootId,
      botTurnId: turn.id,
      deciderId: this.bots.get(turn.botId)!.ownerId,
    })
    this.emit({ _tag: "ApprovalUpserted", approval })
    this.publish(card)
    this.setBotStatus(turn.botId, "needs-you", "1 waiting")
    if (this.bots.get(turn.botId)!.ownerId === this.meId)
      this.addInbox({ kind: "approval", actorId: turn.botId, approval })
  }

  /** Like the server: owner only, every question answered, a choice is an option unless free text is allowed. */
  answer(approvalId: string, answers: Answers): Approval {
    const a = this.approval(approvalId)
    if (!a.questions) throw new FakeError("Invalid", "Not a question")
    if (a.state !== "pending") return a
    for (const key of Object.keys(answers))
      if (!a.questions.some((q) => q.id === key)) throw new FakeError("Invalid", `No question ${key}`)
    for (const q of a.questions) {
      const given = answers[q.id]
      const values = typeof given === "string" ? [given] : (given ?? [])
      const options = q.options.map((o) => o.value ?? o.label)
      if (values.length === 0 || values.some((v) => v.trim() === "")) throw new FakeError("Invalid", `Answer ${q.id}`)
      if (typeof given !== "string" && !q.multiSelect) throw new FakeError("Invalid", `${q.id} takes one answer`)
      if (!q.allowCustomAnswer && values.some((v) => !options.includes(v)))
        throw new FakeError("Invalid", `${q.id}: pick one of the options`)
    }
    const next: Approval = { ...a, answers, state: "allowed", decidedBy: id(this.meId), decidedAt: this.now() }
    this.approvals.set(a.id, next)
    this.emit({ _tag: "ApprovalUpserted", approval: next })
    for (const list of this.messages.values())
      for (const m of list) if (m.kind === "approval" && m.ref === a.id) this.replace({ ...m, body: "Answered" })
    const turn = this.turns.get(a.turnId)
    if (!turn || turn.done) return next
    turn.approvalId = null
    const at = (ms: number, f: () => void) => turn.timers.push(this.later(ms, () => !turn.done && f()))
    at(100, () => {
      this.setBotStatus(turn.botId, "working", "Making the change")
      this.todo(turn, 2)
    })
    at(900, () => this.step(turn, { kind: "file", title: "Edited apps/web/src/features/bot/view.ts", detail: null }))
    at(1500, () => this.todo(turn, 3))
    at(2100, () => this.step(turn, { kind: "command", title: "Ran bun run test: 42 passed", detail: null }))
    at(2400, () => this.todo(turn, 4))
    const said = Object.values(answers)
      .map((v) => (typeof v === "string" ? v : v.join(", ")))
      .join("; ")
    const rest = `Done, going by your answers (${said}). The change is in and the checks pass.`
    words(rest).forEach((w, i) => at(2800 + i * 60, () => this.stream(turn, w)))
    at(2900 + words(rest).length * 60, () => this.finish(turn))
    return next
  }

  private stream(turn: Turn, chunk: string) {
    turn.text += chunk
    const m = this.find(turn.replyId)
    if (m) this.replace({ ...m, body: turn.text, streaming: true })
  }

  private step(turn: Turn, step: TurnStep) {
    const m = this.insertMessage({
      conversationId: turn.conversationId,
      authorId: turn.botId,
      body: step.title,
      kind: "bot-step",
      ref: step.kind,
      threadRootId: turn.rootId,
      botTurnId: turn.id,
    })
    this.emit({ _tag: "BotStep", botId: id(turn.botId), turnId: id(turn.id), replyMessageId: id(turn.replyId), step })
    this.emit({ _tag: "MessageUpserted", message: m })
  }

  private requestApproval(turn: Turn, tool: string, summary: string, detail: string) {
    const rule = this.rules.find(
      (r) =>
        r.botId === turn.botId &&
        r.tool === tool &&
        (r.pattern === null || r.pattern === (r.match === "prefix" ? commandPrefix(summary) : summary)),
    )
    if (rule) {
      this.step(turn, {
        kind: "info",
        title: `Allowed by your rule: ${tool} ${rule.pattern ?? ""}`.trim(),
        detail: null,
      })
      this.finishAfterAllow(turn)
      return
    }
    const approval: Approval = {
      id: id(this.nextId("a")),
      botId: id(turn.botId),
      turnId: id(turn.id),
      conversationId: id(turn.conversationId),
      t3RequestId: id(this.nextId("req")),
      tool,
      summary,
      detail,
      questions: null,
      answers: null,
      state: "pending",
      decidedBy: null,
      decidedAt: null,
      createdAt: this.now(),
      reason: "mode",
      similar: tool === "command" ? commandPrefix(summary) : null,
      action: null,
      groupId: null,
    }
    turn.approvalId = approval.id
    this.approvals.set(approval.id, approval)
    const card = this.insertMessage({
      conversationId: turn.conversationId,
      authorId: turn.botId,
      body: "Needs approval", // like the server: the command is for the owner only
      kind: "approval",
      ref: approval.id,
      threadRootId: turn.rootId,
      botTurnId: turn.id,
      deciderId: this.bots.get(turn.botId)!.ownerId,
    })
    this.emit({ _tag: "ApprovalUpserted", approval })
    this.publish(card)
    this.setBotStatus(turn.botId, "needs-you", "1 waiting")
    const bot = this.bots.get(turn.botId)!
    if (bot.ownerId === this.meId) this.addInbox({ kind: "approval", actorId: turn.botId, approval })
  }

  private finishAfterAllow(turn: Turn) {
    const at = (ms: number, f: () => void) => turn.timers.push(this.later(ms, () => !turn.done && f()))
    at(100, () => this.setBotStatus(turn.botId, "working", "Running tests"))
    at(700, () =>
      this.step(turn, {
        kind: "command",
        title: "Ran bun run test: 42 passed, 1 failed",
        detail: "checkout.test.ts › pays once",
      }),
    )
    const rest =
      "The checkout test races the mocked payment webhook. Awaiting the webhook before asserting fixes it. Want me to prepare the fix?"
    words(rest).forEach((w, i) => at(1000 + i * 60, () => this.stream(turn, w)))
    at(1100 + words(rest).length * 60, () => this.finish(turn))
  }

  private finish(turn: Turn, text?: string) {
    turn.done = true
    turn.timers.forEach(clearTimeout)
    if (text !== undefined) turn.text = turn.text + (turn.text ? "\n\n" : "") + text
    const m = this.find(turn.replyId)
    if (m) this.replace({ ...m, body: turn.text || "Stopped.", streaming: false })
    this.emitHomeFor(turn.conversationId)
    const waiting = [...this.approvals.values()].filter((a) => a.botId === turn.botId && a.state === "pending").length
    this.setBotStatus(turn.botId, waiting > 0 ? "needs-you" : "idle", waiting > 0 ? `${waiting} waiting` : null)
  }

  decide(approvalId: string, decision: ApprovalDecision): Approval {
    const a = this.approvals.get(approvalId)
    if (!a) throw new FakeError("NotFound", "approval")
    if (this.bots.get(a.botId)?.ownerId !== this.meId) throw new FakeError("Forbidden", "Only the Bot owner can decide")
    if (a.questions) throw new FakeError("Invalid", "Answer the question instead")
    if (decision === "always-allow-similar" && a.similar === null)
      throw new FakeError("Invalid", "Only this exact request can always be allowed")
    if (a.state !== "pending") return a
    const always = decision === "always-allow" || decision === "always-allow-similar"
    const next: Approval = {
      ...a,
      state: decision === "deny" ? "denied" : "allowed",
      decidedBy: id(this.meId),
      decidedAt: this.now(),
    }
    this.approvals.set(a.id, next)
    this.emit({ _tag: "ApprovalUpserted", approval: next })
    // Like the server: the card message says how it closed, so everyone can see it.
    for (const list of this.messages.values())
      for (const m of list)
        if (m.kind === "approval" && m.ref === a.id)
          this.replace({
            ...m,
            body: decision === "deny" ? "Denied" : always ? "Always allowed" : "Allowed",
          })
    if (always) {
      this.rules.push({
        id: id(this.nextId("r")),
        botId: a.botId,
        tool: a.tool,
        pattern: decision === "always-allow-similar" ? a.similar : a.summary,
        match: decision === "always-allow-similar" ? "prefix" : "exact",
        createdBy: id(this.meId),
        createdAt: this.now(),
      })
    }
    const turn = this.turns.get(a.turnId)
    const more = [...this.approvals.values()].some((x) => x.turnId === a.turnId && x.state === "pending")
    if (turn && !turn.done && !more) {
      turn.approvalId = null
      if (decision === "deny") {
        this.step(turn, { kind: "info", title: `Denied: ${a.summary}`, detail: null })
        this.finish(turn, "Okay, I won't run that. Tell me if you want another way.")
      } else this.finishAfterAllow(turn)
    } else if (!more) this.setBotStatus(a.botId, "idle", null)
    return next
  }

  /** A "single" bot-chat starts over: a divider in the flow. Owner only, not while a turn runs there. */
  newConversation(conversationId: string) {
    const c = this.conversation(conversationId)
    if (c.kind !== "bot-chat" || !c.botId) throw new FakeError("NotFound", "conversation")
    const bot = this.ownBot(c.botId)
    if ([...this.turns.values()].some((t) => !t.done && t.conversationId === c.id))
      throw new FakeError("Invalid", `${bot.displayName} is still working here; stop it first`)
    this.publish(
      this.insertMessage({
        conversationId: c.id,
        authorId: bot.id,
        body: "New conversation",
        kind: "system",
        ref: "new-conversation",
      }),
    )
  }

  stop(turnId: string) {
    const turn = this.turns.get(turnId)
    if (!turn || turn.done) return
    if (turn.approvalId) {
      const a = this.approvals.get(turn.approvalId)!
      const expired: Approval = { ...a, state: "expired" }
      this.approvals.set(a.id, expired)
      this.emit({ _tag: "ApprovalUpserted", approval: expired })
    }
    this.finish(turn, "Stopped.")
  }

  // ---- reads -------------------------------------------------------------------

  list(conversationId: string, beforeSeq: number | null, limit: number) {
    this.conversation(conversationId)
    const flow = this.mainFlow(conversationId).filter((m) => beforeSeq === null || m.seq < beforeSeq)
    return flow.slice(-limit).map((m) => this.read(m))
  }

  searchMessages(conversationId: string, query: string, limit: number) {
    this.conversation(conversationId)
    const q = searchText(query.trim())
    if (q.length < 2) throw new FakeError("Invalid", "Type at least 2 characters")
    return (this.messages.get(conversationId) ?? [])
      .filter((m) => m.deletedAt === null && (m.kind === "text" || m.kind === "bot-reply" || m.kind === "bot-html"))
      .filter((m) => !this.hidden.has(m.id) && searchText(messageText(m)).includes(q))
      .slice(-Math.min(limit, 50))
      .reverse()
      .map((m) => this.read(m))
  }

  thread(rootId: string, beforeSeq: number | null = null, limit = 100) {
    const root = this.find(rootId)
    if (!root) throw new FakeError("NotFound", "message")
    this.conversation(root.conversationId)
    return {
      root: this.hidden.has(root.id) ? this.tombstone(root) : this.read(root),
      replies: (this.messages.get(root.conversationId) ?? [])
        .filter((m) => m.threadRootId === rootId && !this.hidden.has(m.id) && (beforeSeq === null || m.seq < beforeSeq))
        .slice(-limit)
        .map((m) => this.read(m)),
      subscribed: this.following.has(rootId),
      mutedUntil: this.chats.threadMutedUntil(rootId),
    }
  }

  /** `messages.shared`: photos, files, links or voice messages, newest first. */
  shared(conversationId: string, kind: SharedKind, beforeSeq: number | null, limit: number) {
    this.conversation(conversationId)
    const is = (m: Message) => {
      if (kind === "links") return (m.kind === "text" || m.kind === "bot-reply") && findLinks(m.body).length > 0
      const first = m.content?._tag === "media" ? m.content.items[0]?.kind : undefined
      if (first === undefined) return false
      return kind === (first === "voice" ? "voice" : first === "image" || first === "video" ? "photos" : "files")
    }
    return (this.messages.get(conversationId) ?? [])
      .filter((m) => m.deletedAt === null && !this.hidden.has(m.id) && is(m))
      .filter((m) => beforeSeq === null || m.seq < beforeSeq)
      .slice(-limit)
      .reverse()
      .map((m) => this.read(m))
  }

  conversationInfo(conversationId: string) {
    const conversation = this.conversation(conversationId)
    return {
      conversation,
      members: this.membersOf(conversationId),
      lastReadSeq: this.participants.get(conversationId)!.get(this.meId) ?? 0,
      receipts: this.receiptsOf(conversationId),
    }
  }

  private rawReceiptsOf(conversationId: string) {
    const read = this.participants.get(conversationId)!
    return [...read.keys()]
      .filter((m) => m !== this.meId)
      .map((m) => ({
        memberId: id<Receipt["memberId"]>(m),
        deliveredSeq: Math.max(this.delivered.get(conversationId)?.get(m) ?? 0, read.get(m) ?? 0),
        readSeq: read.get(m) ?? 0,
      }))
  }

  /** Reads show only between two people who both have read receipts on; otherwise "delivered" is as far as a check goes. */
  private readsShown(memberId: string) {
    return this.myPrivacy.readReceipts && (this.theirPrivacy.get(memberId)?.readReceipts ?? true)
  }

  private receiptsOf(conversationId: string) {
    const asked = this.conversations.get(conversationId)?.request?.to
    return this.rawReceiptsOf(conversationId).map((r) =>
      r.memberId === (asked as string | undefined)
        ? { ...r, deliveredSeq: 0, readSeq: 0 }
        : this.readsShown(r.memberId)
          ? r
          : { ...r, readSeq: 0 },
    )
  }

  /** Moves another member's mark up (never down), stamps the messages it newly covers, and tells my sessions. */
  private setMark(conversationId: string, memberId: string, field: "deliveredSeq" | "readSeq", seq: number) {
    const before = this.rawReceiptsOf(conversationId).find((r) => r.memberId === memberId)
    if (!before || before[field] >= seq) return
    const read = this.participants.get(conversationId)!
    if (field === "readSeq") read.set(memberId, seq)
    else this.delivered.set(conversationId, (this.delivered.get(conversationId) ?? new Map()).set(memberId, seq))
    const at = this.now()
    for (const m of this.mainFlow(conversationId)) {
      if (m.seq <= before[field] || m.seq > seq) continue
      const times = this.markTimes.get(m.id) ?? new Map()
      const t = times.get(memberId) ?? {}
      times.set(memberId, field === "readSeq" ? { deliveredAt: at, ...t, readAt: at } : { ...t, deliveredAt: at })
      this.markTimes.set(m.id, times)
    }
    if (this.conversations.get(conversationId)?.request?.to === (memberId as string)) return
    const receipt = this.receiptsOf(conversationId).find((r) => r.memberId === memberId)!
    this.emit({ _tag: "ReceiptChanged", conversationId: id(conversationId), receipt })
  }

  /** My app has these conversations up to `seq` (marks only go up). */
  markDelivered(marks: ReadonlyArray<{ conversationId: string; seq: number }>) {
    for (const { conversationId, seq } of marks) {
      this.conversation(conversationId)
      const mine = this.delivered.get(conversationId) ?? new Map()
      this.delivered.set(conversationId, mine.set(this.meId, Math.max(mine.get(this.meId) ?? 0, seq)))
    }
  }

  /** After bootstrap: every conversation I'm in, rooms included, delivered up to its newest message. */
  markAllDelivered() {
    for (const [conversationId, parts] of this.participants)
      if (parts.has(this.meId))
        this.markDelivered([{ conversationId, seq: this.mainFlow(conversationId).at(-1)?.seq ?? 0 }])
  }

  /** Who has my message and since when; the author only. Times are kept 48 h. */
  messageReceipts(messageId: string): Array<MessageReceipt> {
    const m = this.find(messageId)
    if (!m) throw new FakeError("NotFound", "message")
    this.conversation(m.conversationId)
    if (m.authorId !== this.meId) throw new FakeError("Forbidden", "Only the author can see who has a message")
    const asked = this.conversations.get(m.conversationId)?.request?.to as string | undefined
    return this.receiptsOf(m.conversationId).map((r) => {
      if (r.memberId === asked) return { memberId: r.memberId, state: "sent", deliveredAt: null, readAt: null }
      const t = this.now() - m.createdAt > RECEIPT_TIMES_MS ? null : (this.markTimes.get(m.id)?.get(r.memberId) ?? {})
      const delivered = r.deliveredSeq >= m.seq
      const read = r.readSeq >= m.seq
      const reads = this.readsShown(r.memberId)
      const raw = this.rawReceiptsOf(m.conversationId).find((x) => x.memberId === r.memberId)!
      const shown = reads && read
      return {
        memberId: r.memberId,
        state: shown ? "read" : delivered || raw.readSeq >= m.seq ? "delivered" : "sent",
        deliveredAt: (delivered || raw.readSeq >= m.seq) && t ? (t.deliveredAt ?? m.createdAt) : null,
        readAt: shown && t ? (t.readAt ?? m.createdAt) : null,
      } as MessageReceipt
    })
  }

  markRead(conversationId: string, seq: number) {
    this.conversation(conversationId)
    const parts = this.participants.get(conversationId)!
    if ((parts.get(this.meId) ?? 0) >= seq) return
    parts.set(this.meId, seq)
    this.emit({ _tag: "Read", marker: { conversationId: id(conversationId), memberId: id(this.meId), seq } })
    const channel = this.channels.byConversation(conversationId)
    if (channel) this.channels.onRead(channel, seq)
    else this.emitHomeFor(conversationId)
  }

  groupInfo(groupId: string) {
    const group = this.groups.get(groupId)
    if (!group) throw new FakeError("NotFound", "group")
    const me = this.members.find((m) => m.groupId === groupId && m.memberId === this.meId)
    if (!me) throw new FakeError("Forbidden", "You are not in this Group")
    const book = this.roleBook
    // Seeds `@everyone` and Admin (and gives admins the Admin role) before members are read, as the migration did.
    book.rolesOf(groupId)
    const myPermissions = book.groupPermissions(groupId, this.meId)
    return {
      group,
      sections: [...this.sections.values()]
        .filter((s) => s.groupId === groupId)
        .sort((a, b) => a.position - b.position),
      // A room I can't view isn't listed.
      rooms: [...this.rooms.values()]
        .filter((r) => r.groupId === groupId && this.participants.get(r.conversationId)?.has(this.meId))
        .sort((a, b) => a.position - b.position)
        .map((room) => ({
          room,
          ...this.unreadOf(room.conversationId),
          myPermissions: book.roomPermissions(room, this.meId),
          level: this.chats.roomNotify(room.conversationId).level,
          mutedUntil: this.chats.roomNotify(room.conversationId).mutedUntil,
        })),
      members: this.firstMembers(groupId),
      me,
      myPermissions,
      channelLinks: this.channels.linksOf(groupId),
    }
  }

  /** Like the server's requireRole: a member, and an owner or admin when `admin`. */
  requireRole(groupId: string, admin: boolean) {
    const { me } = this.groupInfo(groupId)
    if (admin && me.role === "member") throw new FakeError("Forbidden", "Only admins can do this")
    return me
  }

  /** The Group a room conversation belongs to, if it is one. */
  private groupOf(c: Conversation) {
    return c.roomId ? (this.rooms.get(c.roomId)?.groupId ?? null) : null
  }

  /** The approval, if it is one of my Bots' (server: owner only). */
  approval(approvalId: string) {
    const a = this.approvals.get(approvalId)
    if (!a) throw new FakeError("NotFound", "approval")
    if (this.bots.get(a.botId)?.ownerId !== this.meId)
      throw new FakeError("Forbidden", "Only the Bot's owner can see its approvals")
    return a
  }

  pendingApprovals() {
    return [...this.approvals.values()].filter(
      (a) => a.state === "pending" && this.bots.get(a.botId)?.ownerId === this.meId,
    )
  }

  /** As many as the server gives in one answer: the first who joined. */
  private firstMembers(groupId: string) {
    return this.members
      .filter((m) => m.groupId === groupId)
      .sort((a, b) => a.joinedAt - b.joinedAt || (a.memberId < b.memberId ? -1 : 1))
      .slice(0, MEMBER_CAP)
  }

  groupMembers(groupId: string): ConversationMembers {
    this.groupInfo(groupId)
    return this.profiles(this.firstMembers(groupId).map((m) => m.memberId))
  }

  profiles(ids: ReadonlyArray<string>): ConversationMembers {
    return {
      people: ids.filter((m) => m.startsWith("p_")).map((m) => this.personWithStatus(m)),
      bots: ids.filter((m) => this.bots.has(m)).map((m) => this.botWithStatus(m)),
      guests: [],
      former: [],
    }
  }

  // ---- pins (SPEC decision 15) -------------------------------------------------

  /** Who may pin for everyone: either person in a Chat, the person (and the Bot) in a Bot chat, PinMessages in a room. */
  private mayPin(c: Conversation, memberId: string = this.meId) {
    if (c.kind !== "room") return true
    const room = c.roomId ? this.rooms.get(c.roomId) : undefined
    return room !== undefined && this.roleBook.roomPermissions(room, memberId).includes("PinMessages")
  }

  /** The pins of a flow `memberId` sees: shared ones and their own, newest pin first. */
  private flowPins(conversationId: string, threadRootId: string | null, memberId: string = this.meId) {
    return this.pinList
      .filter(
        (p) =>
          p.conversationId === conversationId &&
          p.threadRootId === threadRootId &&
          (p.owner === null || p.owner === memberId),
      )
      .sort((a, b) => b.pinnedAt - a.pinnedAt)
  }

  pinned(conversationId: string, threadRootId: string | null): Array<PinnedMessage> {
    this.conversation(conversationId)
    return this.flowPins(conversationId, threadRootId).flatMap((p) => {
      const m = this.find(p.messageId)
      return m && m.deletedAt === null && !this.hidden.has(m.id)
        ? [{ message: this.read(m), pinnedAt: p.pinnedAt, pinnedBy: id(p.pinnedBy), onlyForMe: p.owner !== null }]
        : []
    })
  }

  pin(messageId: string, pinned: boolean, forEveryone: boolean, notify: boolean, by: string = this.meId) {
    const { m, c } = this.owned(messageId)
    const flow = { conversationId: c.id as string, threadRootId: m.threadRootId as string | null }
    const owner = forEveryone ? null : by
    if (!forEveryone && c.kind !== "chat") throw new FakeError("Invalid", "Only a Chat has pins for me only")
    if (forEveryone && !this.mayPin(c, by)) throw new FakeError("Forbidden", "You can't pin messages here")
    if (forEveryone) this.acceptedFirst(c)
    const at = this.pinList.findIndex((p) => p.messageId === m.id && p.owner === owner)
    if (!pinned) {
      if (at < 0) return this.pinned(flow.conversationId, flow.threadRootId)
      this.pinList.splice(at, 1)
      if (owner === null) this.emit({ _tag: "MessageUpserted", message: m })
      return this.pinned(flow.conversationId, flow.threadRootId)
    }
    if (at >= 0) return this.pinned(flow.conversationId, flow.threadRootId)
    if (m.deletedAt !== null || m.streaming || !["text", "bot-reply"].includes(m.kind))
      throw new FakeError("Invalid", "This message can't be pinned")
    const count = this.pinList.filter(
      (p) => p.conversationId === flow.conversationId && p.threadRootId === flow.threadRootId && p.owner === owner,
    ).length
    if (count >= MAX_PINS) throw new FakeError("Invalid", `A flow holds ${MAX_PINS} pins at most`)
    this.pinList.push({ messageId: m.id, ...flow, pinnedAt: this.now(), pinnedBy: by, owner })
    if (forEveryone) {
      this.emit({ _tag: "MessageUpserted", message: m })
      this.pinNotice(m, by, notify && c.kind === "room")
    }
    return this.pinned(flow.conversationId, flow.threadRootId)
  }

  unpinAll(conversationId: string, threadRootId: string | null) {
    const c = this.conversation(conversationId)
    const shared = this.mayPin(c)
    const freed: Array<string> = []
    for (let i = this.pinList.length - 1; i >= 0; i--) {
      const p = this.pinList[i]!
      if (p.conversationId !== conversationId || p.threadRootId !== threadRootId) continue
      if (p.owner === this.meId || (p.owner === null && shared)) {
        this.pinList.splice(i, 1)
        if (p.owner === null) freed.push(p.messageId)
      }
    }
    for (const messageId of freed) {
      const m = this.find(messageId)
      if (m) this.emit({ _tag: "MessageUpserted", message: m })
    }
  }

  /** "Ali pinned “…”" in the pinned message's own flow; in a room with `notify`, my Inbox gets it when someone else pinned. */
  private pinNotice(m: Message, by: string, notify: boolean) {
    const event: GroupEvent = {
      type: "pinned",
      actor: id(by),
      message: m.id,
      excerpt: messageText(m).slice(0, REPLY_EXCERPT),
    }
    const notice = this.insertMessage({
      conversationId: m.conversationId,
      authorId: by,
      body: JSON.stringify(event),
      kind: "system",
      ref: GROUP_EVENT_REF,
      threadRootId: m.threadRootId,
    })
    this.emit({ _tag: "MessageUpserted", message: notice })
    if (m.threadRootId) {
      const root = this.find(m.threadRootId)
      if (root) this.emit({ _tag: "MessageUpserted", message: root })
    }
    if (notify && by !== this.meId && !this.hidden.has(m.id))
      this.addInbox({ kind: "mention", pin: true, actorId: by, message: m })
  }

  // ---- writes ------------------------------------------------------------------

  /** A message in a conversation I'm in (server: loadOwned). */
  private owned(messageId: string) {
    const m = this.find(messageId)
    if (!m) throw new FakeError("NotFound", "message")
    return { m, c: this.conversation(m.conversationId) }
  }

  /** Telegram's "Remove preview": the author only. Mirrors MessageService.removeLinkPreview. */
  removeLinkPreview(messageId: string) {
    const { m } = this.owned(messageId)
    if (m.authorId !== this.meId) throw new FakeError("Forbidden", "Only the author can remove the preview")
    return this.replace({ ...m, linkPreview: null })
  }

  edit(messageId: string, body: string, spans?: ReadonlyArray<StickerSpan>) {
    const { m, c } = this.owned(messageId)
    if (m.authorId !== this.meId) throw new FakeError("Forbidden", "Only the author can edit a message")
    this.acceptedFirst(c)
    if (m.deletedAt !== null) throw new FakeError("Invalid", "This message was deleted")
    if (body === "" && !m.content) throw new FakeError("Invalid", "A message can't be empty")
    if (c.kind === "channel") this.filter.check(body)
    const edited = this.replace({
      ...m,
      body,
      stickers: this.stickers.resolve(
        body,
        spans ?? keepStickers({ body: m.body, stickers: spansOf(m.stickers) }, body),
      ),
      editedAt: this.now(),
    })
    this.republishReplies(m.id)
    return edited
  }

  /** Any member; a root only. Mirrors MessageService.rename. */
  renameThread(rootId: string, title: string | null) {
    const { m, c } = this.owned(rootId)
    this.acceptedFirst(c)
    if (m.threadRootId !== null) throw new FakeError("Invalid", "Only a thread's first message has a name")
    if (m.deletedAt !== null) throw new FakeError("Invalid", "This message was deleted")
    if (c.kind === "channel") this.filter.check(title)
    return this.replace({ ...m, threadTitle: title?.trim() || null })
  }

  // ---- threads (mirrors ThreadService) ------------------------------------------

  private checkPostTags(room: Room, tagIds: ReadonlyArray<string>) {
    if (new Set(tagIds).size > MAX_POST_TAGS) throw new FakeError("Invalid", `A Post has at most ${MAX_POST_TAGS} tags`)
    for (const t of tagIds)
      if (!room.tags.some((x) => x.id === t)) throw new FakeError("Invalid", "A tag is not in this room")
  }

  /** A forum Post's tags: its author or ManageThreads. Mirrors ThreadService.setTags. */
  setPostTags(rootId: string, tagIds: ReadonlyArray<string>) {
    const { m, c } = this.owned(rootId)
    const room = c.roomId ? this.rooms.get(c.roomId) : undefined
    if (!room || room.kind !== "forum" || m.threadRootId !== null) throw new FakeError("Invalid", "Not a Post")
    if (m.deletedAt !== null) throw new FakeError("Invalid", "This message was deleted")
    if (m.authorId !== this.meId && !this.roleBook.roomPermissions(room, this.meId).includes("ManageThreads"))
      throw new FakeError("Forbidden", "Only who wrote the Post or a moderator can change its tags")
    this.checkPostTags(room, tagIds)
    return this.replace({ ...m, tags: [...new Set(tagIds)] })
  }

  /** A forum room's whole tag list: new ones get ids; a removed tag leaves every Post. */
  setRoomTags(room: Room, tags: ReadonlyArray<{ id: string | null; name: string }>): Room {
    if (room.kind !== "forum") throw new FakeError("Invalid", "Only a forum room has tags")
    if (tags.length > MAX_ROOM_TAGS) throw new FakeError("Invalid", `A room has at most ${MAX_ROOM_TAGS} tags`)
    const names = new Set<string>()
    const next: Array<RoomTag> = tags.map((t) => {
      const name = t.name.trim()
      if (names.has(name.toLowerCase())) throw new FakeError("Conflict", `The tag ${name} is there already`)
      names.add(name.toLowerCase())
      if (t.id !== null && !room.tags.some((x) => x.id === t.id))
        throw new FakeError("Invalid", "A tag is not in this room")
      return { id: t.id ?? this.nextId("tg"), name }
    })
    const kept = new Set(next.map((t) => t.id))
    for (const m of this.messages.get(room.conversationId) ?? [])
      if (m.tags.some((t) => !kept.has(t))) this.replace({ ...m, tags: m.tags.filter((t) => kept.has(t)) })
    return { ...room, tags: next }
  }

  private ownedThread(rootId: string) {
    const { m, c } = this.owned(rootId)
    if (m.threadRootId !== null || m.lastReplyAt === null) throw new FakeError("Invalid", "Not a thread")
    return { m, c }
  }

  private moderateThread(m: Message, c: Conversation, what: string) {
    if (m.authorId === this.meId) return
    const groupId = this.groupOf(c)
    const role = groupId ? this.members.find((x) => x.groupId === groupId && x.memberId === this.meId)?.role : null
    if (role !== "owner" && role !== "admin")
      throw new FakeError("Forbidden", `Only who started the thread or a Group admin can ${what} it`)
  }

  private follow(root: Message, on: boolean) {
    if (this.following.has(root.id) === on) return
    if (on) this.following.add(root.id)
    else this.following.delete(root.id)
    this.emit({
      _tag: "ThreadSubscribed",
      conversationId: root.conversationId,
      rootMessageId: root.id,
      subscribed: on,
      mutedUntil: this.chats.threadMutedUntil(root.id),
    })
  }

  subscribeThread(rootId: string, on: boolean) {
    this.follow(this.ownedThread(rootId).m, on)
  }

  threadsIn(
    conversationId: string,
    closed: boolean,
    subscribed: boolean,
    before: ThreadCursor | null,
    limit: number,
  ): Array<ThreadSummary> {
    this.conversation(conversationId)
    return (this.messages.get(conversationId) ?? [])
      .filter(
        (m) =>
          m.threadRootId === null &&
          m.lastReplyAt !== null &&
          !this.hidden.has(m.id) &&
          (m.threadClosedAt !== null) === closed &&
          (!subscribed || this.following.has(m.id)),
      )
      .sort((a, b) => b.lastReplyAt! - a.lastReplyAt! || (b.id < a.id ? -1 : 1))
      .filter(
        (m) =>
          !before || m.lastReplyAt! < before.lastReplyAt || (m.lastReplyAt === before.lastReplyAt && m.id < before.id),
      )
      .slice(0, Math.min(limit, 100))
      .map((m) => ({
        root: this.read(m),
        unread:
          (this.lastReplySeq.get(m.id) ?? 0) > (this.threadReads.get(m.id) ?? 0) &&
          (this.messages.get(conversationId) ?? []).some(
            (r) =>
              r.threadRootId === m.id &&
              r.seq > (this.threadReads.get(m.id) ?? 0) &&
              r.ref !== GROUP_EVENT_REF &&
              !this.hidden.has(r.id),
          ),
        subscribed: this.following.has(m.id),
        mutedUntil: this.chats.threadMutedUntil(m.id),
      }))
  }

  setThreadClosed(rootId: string, closed: boolean) {
    const { m, c } = this.ownedThread(rootId)
    this.moderateThread(m, c, closed ? "close" : "reopen")
    return this.replace({
      ...m,
      threadClosedAt: closed ? (m.threadClosedAt ?? this.now()) : null,
      threadClosedBy: closed ? (m.threadClosedBy ?? id(this.meId)) : null,
    })
  }

  deleteThread(rootId: string) {
    const { m, c } = this.ownedThread(rootId)
    this.moderateThread(m, c, "delete")
    for (const t of this.turns.values())
      if (!t.done && t.rootId === rootId)
        throw new FakeError("Invalid", "A Bot is still working in this thread. Stop it first.")
    const list = this.messages.get(m.conversationId)!
    const gone = new Set(list.filter((x) => x.threadRootId === rootId).map((x) => x.id))
    this.messages.set(
      m.conversationId,
      list.filter((x) => !gone.has(x.id)),
    )
    for (let i = this.inbox.length - 1; i >= 0; i--)
      if (this.inbox[i]!.messageId && gone.has(this.inbox[i]!.messageId!)) this.inbox.splice(i, 1)
    this.lastReplySeq.delete(rootId)
    this.threadReads.delete(rootId)
    this.following.delete(rootId)
    this.chats.forgetThread(rootId)
    this.emit({ _tag: "ThreadDeleted", conversationId: m.conversationId, rootMessageId: m.id })
    this.replace({
      ...m,
      replyCount: 0,
      lastReplyAt: null,
      threadTitle: null,
      tags: [],
      channelId: null,
      signature: null,
      views: null,
      threadClosedAt: null,
      threadClosedBy: null,
    })
  }

  markThreadRead(rootId: string) {
    this.ownedThread(rootId)
    this.threadReads.set(rootId, this.lastReplySeq.get(rootId) ?? 0)
  }

  delete(messageId: string) {
    const { m, c } = this.owned(messageId)
    const channel = this.channels.byConversation(c.id)
    if (m.authorId !== this.meId && channel) {
      if (!this.channels.amAdmin(channel.id))
        throw new FakeError("Forbidden", "Only the author can delete a message here")
    } else if (m.authorId !== this.meId) {
      const groupId = this.groupOf(c)
      const role = groupId ? this.members.find((x) => x.groupId === groupId && x.memberId === this.meId)?.role : null
      if (role !== "owner" && role !== "admin")
        throw new FakeError("Forbidden", "Only the author or a Group admin can delete a message")
    }
    if (m.deletedAt === null) this.eraseMessage(messageId)
  }

  /** The same without asking who may: a report was decided. */
  eraseMessage(messageId: string) {
    const m = this.find(messageId)!
    this.votes.delete(m.id)
    this.closedPolls.delete(m.id)
    this.marks.delete(m.id)
    // Deleting a message unpins it, for everyone (before it is published, so it carries no pinnedAt).
    for (let i = this.pinList.length - 1; i >= 0; i--)
      if (this.pinList[i]!.messageId === m.id) this.pinList.splice(i, 1)
    this.replace({ ...m, body: "", content: null, deletedAt: this.now() })
    this.republishReplies(m.id)
  }

  /** `messages.deleteItem`: one item of my album; the last one deletes the message. */
  deleteItem(messageId: string, mediaId: string): Message {
    const { m } = this.owned(messageId)
    if (m.authorId !== this.meId) throw new FakeError("Forbidden", "Only the author can delete an album's items")
    if (m.deletedAt !== null) throw new FakeError("Invalid", "This message was deleted")
    if (m.content?._tag !== "media") throw new FakeError("Invalid", "This message has no files")
    const items = m.content.items.filter((i) => i.id !== (mediaId as string))
    if (items.length === m.content.items.length) throw new FakeError("NotFound", "media")
    if (items.length === 0) this.delete(m.id)
    else {
      this.replace({ ...m, content: { _tag: "media", items } })
      this.republishReplies(m.id)
    }
    return this.read(this.find(m.id)!)
  }

  private tombstone(m: Message): Message {
    return {
      ...m,
      hidden: true,
      kind: "text",
      ref: null,
      body: "",
      replyTo: null,
      content: null,
      linkPreview: null,
      mentions: [],
      stickers: [],
      reactions: [],
      replyCount: 0,
      lastReplyAt: null,
      threadTitle: null,
      deletedAt: this.now(),
      pinnedAt: null,
      pinnedBy: null,
    }
  }

  /** `messages.hide`: "Delete only for me". */
  hide(messageIds: ReadonlyArray<string>) {
    const all = messageIds.map((x) => this.owned(x))
    if (all.some(({ c }) => c.kind === "channel"))
      throw new FakeError("Invalid", "A channel's posts can't be deleted only for you")
    this.hideNow(all.map(({ m }) => m))
  }

  /** Mine to see no more: what I hid, and what I reported, Posts too. */
  hideNow(messages: ReadonlyArray<Message>) {
    const fresh = messages.filter((m) => !this.hidden.has(m.id))
    for (const m of fresh) this.hidden.add(m.id)
    for (let i = this.pinList.length - 1; i >= 0; i--)
      if (this.pinList[i]!.owner === this.meId && this.hidden.has(this.pinList[i]!.messageId)) this.pinList.splice(i, 1)
    for (let i = this.inbox.length - 1; i >= 0; i--) {
      const item = this.inbox[i]!
      if ((item.kind === "mention" || item.kind === "reply") && item.messageId && this.hidden.has(item.messageId))
        this.inbox.splice(i, 1)
    }
    for (const m of fresh) {
      this.emit({ _tag: "MessageUpserted", message: this.tombstone(m) })
      this.follow(m, false)
      const root = m.threadRootId ? this.find(m.threadRootId) : null
      if (root) this.emit({ _tag: "MessageUpserted", message: root })
    }
    for (const conversationId of new Set(fresh.map((m) => m.conversationId as string))) {
      this.emitHomeFor(conversationId)
      if (!this.unreadOf(conversationId).unread)
        this.emit({
          _tag: "Read",
          marker: {
            conversationId: id(conversationId),
            memberId: id(this.meId),
            seq: this.participants.get(conversationId)?.get(this.meId) ?? 0,
          },
        })
    }
  }

  // ---- Chat requests (server: chat_requests) ------------------------------------

  /** While a Chat is a request, its one message is all either of us says there. */
  private acceptedFirst(c: Conversation) {
    if (c.request) throw refuse("Invalid", c.request.to === this.meId ? "chat-request-open" : "chat-request-waiting")
  }

  private accept(c: Conversation): Conversation {
    if (!c.request) return c
    const other = c.request.to === this.meId ? c.request.from : c.request.to
    const plain = { ...c, request: null }
    this.conversations.set(c.id, plain)
    this.requestSent.delete(c.id)
    this.requestDeleted.delete(c.id)
    this.emitHomeFor(c.id)
    if ((other as string) === (c.request.to as string)) {
      const seen = this.statusView(other)
      this.emit({
        _tag: "PresenceChanged",
        memberId: id(other),
        presence: seen.presence,
        dnd: seen.dnd,
        dndUntil: null,
        custom: seen.custom,
        lastSeen: seen.lastSeen,
      })
      const receipt = this.receiptsOf(c.id).find((r) => r.memberId === (other as string))
      if (receipt) this.emit({ _tag: "ReceiptChanged", conversationId: c.id, receipt })
    }
    return plain
  }

  acceptRequest(conversationId: string): Conversation {
    const c = this.conversation(conversationId)
    if (c.request?.from === this.meId) throw new FakeError("Forbidden", "Only they can accept your chat")
    return this.accept(c)
  }

  deleteRequest(conversationId: string) {
    const c = this.conversation(conversationId)
    if (!c.request) throw new FakeError("Invalid", "This Chat isn't a request")
    if (c.request.to !== this.meId) throw new FakeError("Forbidden", "Only they can delete it")
    // Again is fine.
    if (this.requestDeleted.has(c.id)) return
    this.requestDeleted.add(c.id)
    this.hide((this.messages.get(c.id) ?? []).map((m) => m.id))
    this.emit({ _tag: "HomeRowRemoved", conversationId: c.id, groupId: null })
  }

  /** The request between me and this person, whoever sent it. */
  private requestWith(personId: string) {
    return [...this.conversations.values()].find(
      (c) => c.request && ((c.request.from as string) === personId || (c.request.to as string) === personId),
    )
  }

  /** For tests and demos: a stranger starts a Chat with me, with this message. */
  receiveRequest(personId: string, body: string, photo = false): Conversation {
    const c = this.addConversation("chat")
    const asked = { ...c, request: { from: id<never>(personId), to: id<never>(this.meId) } }
    this.conversations.set(c.id, asked)
    this.participants.get(c.id)!.set(this.meId, 0).set(personId, 0)
    this.requestSent.add(c.id)
    const mediaId = id<Media["id"]>(this.nextId("md"))
    const media: Media = {
      ...{ id: mediaId, kind: "image", contentType: "image/svg+xml", name: "photo.svg", size: 1024 },
      ...{ width: 800, height: 600, durationMs: null, waveform: null },
    }
    if (photo)
      this.media.set(mediaId, {
        media,
        url: `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#a8663b"/></svg>')}`,
      })
    const content: Content | null = photo ? { _tag: "media", items: [media] } : null
    this.publish(this.insertMessage({ conversationId: c.id, authorId: personId, body, content }))
    return asked
  }

  /** For tests and demos: the person I asked accepts. */
  accepted(conversationId: string) {
    this.accept(this.conversation(conversationId))
  }

  /** The message as a live poll or to-do list; anything else, or a deleted message, is Invalid. */
  private rich<T extends "poll" | "todo">(messageId: string, tag: T) {
    const { m, c } = this.owned(messageId)
    this.acceptedFirst(c)
    if (m.deletedAt !== null) throw new FakeError("Invalid", "This message was deleted")
    if (m.content?._tag !== tag)
      throw new FakeError("Invalid", `This message has no ${tag === "poll" ? "poll" : "to-do list"}`)
    return { m, c: m.content as Extract<Content, { _tag: T }> }
  }

  vote(messageId: string, optionIds: ReadonlyArray<LocalId>) {
    const { m, c } = this.rich(messageId, "poll")
    if (this.closedPolls.has(m.id)) throw new FakeError("Invalid", "This poll is closed")
    const ids = [...new Set(optionIds)]
    if (ids.some((o) => !c.poll.options.some((x) => x.id === o))) throw new FakeError("Invalid", "Unknown option")
    if (ids.length > 1 && !c.poll.multiple) throw new FakeError("Invalid", "Pick one option")
    const votes = this.votes.get(m.id) ?? new Map<string, Array<LocalId>>()
    this.votes.set(m.id, votes)
    if (ids.length === 0) votes.delete(this.meId)
    else votes.set(this.meId, ids)
    return this.replace(m)
  }

  closePoll(messageId: string) {
    const { m } = this.rich(messageId, "poll")
    if (m.authorId !== this.meId) throw new FakeError("Forbidden", "Only the author can close a poll")
    this.closedPolls.add(m.id)
    return this.replace(m)
  }

  markTodo(messageId: string, itemId: LocalId, done: boolean) {
    const { m, c } = this.rich(messageId, "todo")
    if (m.authorId !== this.meId && !c.todo.othersCanMark)
      throw new FakeError("Forbidden", "Only the author can mark items")
    if (!c.todo.items.some((i) => i.id === itemId)) throw new FakeError("Invalid", "Unknown item")
    const marks = this.marks.get(m.id) ?? []
    const has = marks.some((x) => x.itemId === itemId)
    // Marking an item again changes nothing, and keeps who marked it first.
    if (has === done) return this.read(m)
    this.marks.set(
      m.id,
      done
        ? [...marks, { itemId, by: id(this.meId), at: this.now() as never }]
        : marks.filter((x) => x.itemId !== itemId),
    )
    return this.replace(m)
  }

  /** Live clients see a quote change when the quoted message is edited or deleted. */
  private republishReplies(quotedId: string) {
    for (const [replyId, q] of this.replyToIds) {
      const reply = q === quotedId ? this.find(replyId) : null
      if (reply) this.emit({ _tag: "MessageUpserted", message: reply })
    }
  }

  reactTo(messageId: string, emoji: string, on: boolean, stickerId: string | null = null) {
    const { m, c } = this.owned(messageId)
    this.acceptedFirst(c)
    if (m.deletedAt !== null) throw new FakeError("Invalid", "This message was deleted")
    // A sticker is one kind of its own, whatever its emoji.
    const same = (r: Message["reactions"][number]) =>
      stickerId === null ? r.sticker === null && r.emoji === emoji : r.sticker?.id === stickerId
    const others = m.reactions.filter((r) => !same(r))
    const current = m.reactions.find(same)?.memberIds ?? []
    const ids = on
      ? [...new Set([...current, id<Message["authorId"]>(this.meId)])]
      : current.filter((x) => x !== this.meId)
    const reactions = ids.length
      ? [...others, { emoji, memberIds: ids, sticker: stickerId === null ? null : this.stickers.sticker(stickerId) }]
      : others
    return this.replace({ ...m, reactions })
  }

  /** A status I pick by hand: it wins over my status rules until its `until`, or until the next rule starts. */
  setStatus(custom: Status["custom"], dnd: boolean, dndUntil?: number | null): Status {
    const status = this.statusRules.setManual(custom, dnd, dndUntil)
    for (const at of [custom?.until, status.dndUntil]) {
      if (at === undefined || at === null) continue
      setTimeout(
        // Cleared: back to the rules, or to no status at all (an expired status never comes back).
        () => this.statusRules.evaluate(),
        Math.max(0, at - this.now()),
      )
    }
    return status
  }

  private setMe(patch: Partial<Person>) {
    const person = { ...this.people.get(this.meId)!, ...patch }
    this.people.set(this.meId, person)
    this.emit({ _tag: "PersonChanged", person })
    return person
  }

  updateProfile(displayName: string, handle?: string) {
    if (handle !== undefined && !/^[a-z0-9_]{3,30}$/.test(handle))
      throw new FakeError("Invalid", "A handle is 3–30 of a–z, 0–9 and _")
    const owner = handle === undefined ? null : this.memberByHandle(handle)
    if (owner && owner !== this.meId) throw new FakeError("Conflict", "That handle is taken")
    const me = this.people.get(this.meId)!
    this.filter.check(displayName === me.displayName ? null : displayName, handle === me.handle ? null : handle)
    return this.setMe(handle === undefined ? { displayName } : { displayName, handle })
  }

  changePassword(current: string, next: string) {
    if (current !== this.password) throw new FakeError("Invalid", "Wrong password")
    this.password = next
    this.sessions = this.sessions.filter((s) => s.current)
  }

  revokeSession(sessionId: string) {
    if (!this.sessions.some((s) => s.id === sessionId)) throw new FakeError("NotFound", `session ${sessionId}`)
    this.sessions = this.sessions.filter((s) => s.id !== sessionId)
  }

  createGroup(name: string, firstRoomName: string, memberIds: ReadonlyArray<string> = []) {
    this.filter.check(name)
    const group: Group = {
      id: id(this.nextId("g")),
      name,
      ownerId: id(this.meId),
      photoUpdatedAt: null,
      createdAt: this.now(),
    }
    this.groups.set(group.id, group)
    this.members.push({ groupId: group.id, memberId: id(this.meId), role: "owner", joinedAt: this.now(), roleIds: [] })
    const skipped: Array<PersonWithStatus["person"]["id"]> = []
    for (const p of new Set(memberIds)) {
      this.personWithStatus(p)
      if (p === this.meId) continue
      // Someone whose "Who can add me to Groups" shuts me out (or who blocked me) is left out.
      if (!this.canSee(p, "groupAdds")) {
        skipped.push(id(p))
        continue
      }
      this.members.push({ groupId: group.id, memberId: id(p), role: "member", joinedAt: this.now(), roleIds: [] })
      this.putIn.add(`${group.id} ${p}`)
    }
    const room = this.addRoom(group.id, firstRoomName, null, null)
    this.emit({ _tag: "HomeRowUpserted", row: this.groupRow(group) })
    return { group, room, skipped }
  }

  updateGroup(groupId: string, name: string) {
    this.requireRole(groupId, true)
    const was = this.groups.get(groupId)?.name
    if (was !== name) this.filter.check(name)
    const group = this.setGroup(groupId, { name })
    if (was !== name) this.groupNotice(groupId, { type: "renamed", actor: id(this.meId), name })
    return group
  }

  /** groupId → where joins go and who sees who removed someone; missing: the first room, admins. */
  private noticeSettings = new Map<string, SystemMessageSettings>()

  private firstRoom(groupId: string) {
    return [...this.rooms.values()].find((r) => r.groupId === groupId) ?? null
  }

  systemMessages(groupId: string): SystemMessageSettings {
    this.groupInfo(groupId)
    return (
      this.noticeSettings.get(groupId) ?? { joinRoomId: this.firstRoom(groupId)?.id ?? null, showRemover: "admins" }
    )
  }

  setSystemMessages(groupId: string, joinRoomId: string | null, showRemover: RemoverShown): SystemMessageSettings {
    this.requireRole(groupId, true)
    if (joinRoomId !== null && this.rooms.get(joinRoomId)?.groupId !== groupId)
      throw new FakeError("Invalid", "Pick a room of this Group")
    const settings: SystemMessageSettings = { joinRoomId: id(joinRoomId), showRemover }
    this.noticeSettings.set(groupId, settings)
    return settings
  }

  /** Like the server's GroupNotices: never unread; I remove people only as an admin, so I see the remover unless "none". */
  groupNotice(groupId: string, event: GroupEvent) {
    const settings = this.noticeSettings.get(groupId)
    const join = event.type === "joined" || event.type === "added"
    const roomId = join && settings ? settings.joinRoomId : (this.firstRoom(groupId)?.id ?? null)
    const room = roomId === null ? undefined : this.rooms.get(roomId)
    if (!room) return
    const stored =
      event.type === "removed" && settings?.showRemover === "none"
        ? { type: event.type, member: event.member, banned: event.banned }
        : event
    const message = this.insertMessage({
      conversationId: room.conversationId,
      authorId: event.type === "removed" || !("actor" in event) ? event.member : event.actor,
      body: JSON.stringify(stored),
      kind: "system",
      ref: GROUP_EVENT_REF,
    })
    this.emit({ _tag: "MessageUpserted", message })
  }

  setGroupPhoto(groupId: string, photo: GroupPhoto | null) {
    this.requireRole(groupId, true)
    if (this.options.photoBucket === false) throw new FakeError("Invalid", "Group photos need a bucket (S3_*)")
    if (photo) this.photos.set(groupId, photo)
    else this.photos.delete(groupId)
    const group = this.setGroup(groupId, { photoUpdatedAt: photo ? this.now() : null })
    this.groupNotice(groupId, { type: "photo", actor: id(this.meId), removed: photo === null })
    return group
  }

  setMyPhoto(photo: GroupPhoto | null) {
    this.storePhoto(this.meId, photo)
    return this.setMe({ photoUpdatedAt: photo ? this.now() : null })
  }

  setBotPhoto(botId: string, photo: GroupPhoto | null) {
    this.ownBot(botId)
    this.storePhoto(botId, photo)
    const bot = { ...this.bots.get(botId)!, photoUpdatedAt: photo ? this.now() : null }
    // Like the server: a new photo takes the avatar's place.
    return this.saveBot(photo ? { ...bot, avatar: null } : bot)
  }

  accountPhoto(memberId: string) {
    if (memberId.startsWith("p_") && !this.canSee(memberId, "photo"))
      throw new FakeError("Forbidden", "You can't see this photo")
    const photo = this.photos.get(memberId)
    if (!photo) throw new FakeError("NotFound", "photo")
    return photo
  }

  private storePhoto(key: string, photo: GroupPhoto | null) {
    if (this.options.photoBucket === false) throw new FakeError("Invalid", "Photos need a bucket (S3_*)")
    if (photo) this.photos.set(key, photo)
    else this.photos.delete(key)
  }

  groupPhoto(groupId: string) {
    this.requireRole(groupId, false)
    const photo = this.photos.get(groupId)
    if (!photo) throw new FakeError("NotFound", "photo")
    return photo
  }

  private setGroup(groupId: string, patch: Partial<Group>) {
    const group = { ...this.groups.get(groupId)!, ...patch }
    this.groups.set(groupId, group)
    this.emitGroup(groupId)
    return group
  }

  addRoom(
    groupId: string,
    name: string,
    sectionId: string | null,
    topic: string | null,
    icon: string | null = null,
    kind: RoomKind = "chat",
    tags: ReadonlyArray<RoomTag> = [],
  ): Room {
    const conv = this.addConversation("room", { groupId })
    const room: Room = {
      id: id(this.nextId("r")),
      groupId: id(groupId),
      sectionId: id(sectionId),
      conversationId: conv.id,
      name,
      topic,
      icon,
      position: [...this.rooms.values()].filter((r) => r.groupId === groupId).length,
      kind,
      tags: kind === "forum" ? tags : [],
    }
    this.conversations.set(conv.id, { ...conv, roomId: room.id })
    this.rooms.set(room.id, room)
    for (const m of this.members.filter((x) => x.groupId === groupId))
      this.participants.get(conv.id)!.set(m.memberId, 0)
    return room
  }

  emitGroup(groupId: string) {
    const info = this.groupInfo(groupId)
    this.emit({
      _tag: "GroupChanged",
      group: info.group,
      sections: info.sections,
      rooms: info.rooms.map((r) => r.room),
      channelLinks: info.channelLinks,
    })
    this.emit({ _tag: "HomeRowUpserted", row: this.groupRow(info.group) })
  }

  addConversation(
    kind: Conversation["kind"],
    extra: { groupId?: string; botId?: string; channelId?: string; createdAt?: number } = {},
  ) {
    const c: Conversation = {
      id: id(this.nextId("c")),
      kind,
      roomId: null,
      groupId: id(extra.groupId ?? null),
      botId: id(extra.botId ?? null),
      channelId: id(extra.channelId ?? null),
      request: null,
      createdAt: extra.createdAt ?? this.now(),
    }
    this.conversations.set(c.id, c)
    this.participants.set(c.id, new Map())
    return c
  }

  /** `invited`: I came with their personal invite link: it stands for their "Who can message me", and there is no request. */
  openChat(personId: string, invited = false) {
    if (!this.people.has(personId)) throw new FakeError("NotFound", "person")
    if (this.blocked.has(personId) || this.blockedMe.has(personId))
      throw new FakeError("Forbidden", "You can't message this person")
    for (const c of this.conversations.values()) {
      const p = this.participants.get(c.id)!
      if (c.kind === "chat" && p.has(personId) && p.has(this.meId) && invited) return this.accept(c)
      if (c.kind === "chat" && p.has(personId) && p.has(this.meId))
        return this.requestDeleted.has(c.id) ? { ...c, request: null } : c
    }
    // "Who can message me" stops a new Chat; one that exists stays open.
    if (!invited && !this.canSee(personId, "messages"))
      throw new FakeError("Forbidden", `${this.people.get(personId)!.displayName} doesn't accept new Chats`)
    const c = this.addConversation("chat")
    const opened =
      invited || this.knownTo(personId) ? c : { ...c, request: { from: id<never>(this.meId), to: id<never>(personId) } }
    this.conversations.set(c.id, opened)
    this.participants.get(c.id)!.set(this.meId, 0).set(personId, 0)
    this.emitHomeFor(c.id)
    return opened
  }

  /** They have me in their Contacts, or we share a Group they made or joined themselves: my Chat isn't a request. */
  private knownTo(personId: string) {
    const groups = new Set(
      this.members
        .filter((m) => m.memberId === (personId as string) && !this.putIn.has(`${m.groupId} ${personId}`))
        .map((m) => m.groupId),
    )
    return this.theyHaveMe.has(personId) || this.members.some((m) => m.memberId === this.meId && groups.has(m.groupId))
  }

  openBotChat(botId: string) {
    const bot = this.bots.get(botId)
    if (!bot) throw new FakeError("NotFound", "bot")
    if (bot.kind === "group") throw new FakeError("Forbidden", "This Bot answers only in its Group: it has no Bot Chat")
    if (bot.ownerId !== this.meId && bot.chatAccess === "owner")
      throw new FakeError("Forbidden", "Only the owner can chat with this Bot")
    for (const c of this.conversations.values())
      if (c.kind === "bot-chat" && c.botId === botId) {
        // Closed while it was a Group's: it opens again with its messages, all read.
        const parts = this.participants.get(c.id)!
        if (!parts.has(this.meId)) {
          const last = this.messages.get(c.id)?.at(-1)?.seq ?? 0
          parts.set(this.meId, last).set(botId, last)
          this.emitHomeFor(c.id)
        }
        return c
      }
    const c = this.addConversation("bot-chat", { botId })
    this.participants.get(c.id)!.set(this.meId, 0).set(botId, 0)
    this.emitHomeFor(c.id)
    return c
  }

  createInvite(groupId: string, expiresInMs: number, maxUses: number | null): Invite {
    this.groupInfo(groupId)
    const invite: Invite = {
      code: this.nextId("inv").replace("_", "-"),
      groupId: id(groupId),
      createdBy: id(this.meId),
      expiresAt: this.now() + expiresInMs,
      maxUses,
      uses: 0,
    }
    this.invites.set(invite.code, invite)
    return invite
  }

  previewInvite(code: string) {
    const invite = this.invites.get(code)
    // In the server's words (GroupService).
    const why = this.groupLife.whyDead(code)
    if (!invite || why === "unknown") throw new FakeError("NotFound", "invite")
    if (why === "stopped") throw new FakeError("Invalid", "This invite was stopped")
    if (why === "ended") throw new FakeError("Invalid", "This invite has expired")
    if (why === "used-up") throw new FakeError("Invalid", "This invite has been used up")
    const group = this.groups.get(invite.groupId)!
    return {
      group,
      // People, not Bots, as the server counts them.
      memberCount: this.members.filter((m) => m.groupId === group.id && m.memberId.startsWith("p_")).length,
      expiresAt: invite.expiresAt,
    }
  }

  join(code: string) {
    const { group } = this.previewInvite(code)
    const invite = this.invites.get(code)!
    if (this.roleBook.isBanned(group.id, this.meId)) throw new FakeError("Forbidden", "You're banned from this Group")
    this.invites.set(code, { ...invite, uses: invite.uses + 1 })
    if (!this.members.some((m) => m.groupId === group.id && m.memberId === this.meId)) {
      this.members.push({
        groupId: group.id,
        memberId: id(this.meId),
        role: "member",
        joinedAt: this.now(),
        roleIds: [],
      })
      for (const r of this.rooms.values())
        if (r.groupId === group.id) this.participants.get(r.conversationId)!.set(this.meId, 0)
      this.groupNotice(group.id, { type: "joined", member: id(this.meId) })
    }
    this.emit({ _tag: "HomeRowUpserted", row: this.groupRow(group) })
    return group
  }

  addBotToGroup(groupId: string, botId: string): GroupMember {
    this.groupInfo(groupId)
    const bot = this.bots.get(botId)
    if (!bot) throw new FakeError("NotFound", "bot")
    if (bot.ownerId !== this.meId) throw new FakeError("Forbidden", "Only the owner can add this Bot")
    const existing = this.members.find((m) => m.groupId === groupId && m.memberId === botId)
    if (existing) return existing
    this.kinds.requireEverywhere(bot, "Group")
    return this.joinGroup(groupId, botId)
  }

  /** The Bot or person I add joins; the caller checked it may. */
  joinGroup(groupId: string, botId: string): GroupMember {
    const member: GroupMember = {
      groupId: id(groupId),
      memberId: id(botId),
      role: "member",
      joinedAt: this.now(),
      roleIds: [],
    }
    this.members.push(member)
    for (const r of this.rooms.values())
      if (r.groupId === groupId) this.participants.get(r.conversationId)!.set(botId, 0)
    this.emit({ _tag: "MemberChanged", member, removed: false })
    this.groupNotice(groupId, { type: "added", actor: id(this.meId), member: id(botId) })
    return member
  }

  /** Like the server: admins remove members, only the owner removes an admin, nobody removes the owner. */
  removeMember(groupId: string, memberId: string) {
    const mine = this.requireRole(groupId, true)
    const at = this.members.findIndex((m) => m.groupId === groupId && m.memberId === memberId)
    const target = this.members[at]
    if (!target) throw new FakeError("NotFound", "member")
    if (target.role === "owner") throw new FakeError("Invalid", "The owner can't be removed")
    if (target.role === "admin" && mine.role !== "owner")
      throw new FakeError("Forbidden", "Only the owner can remove an admin")
    if (!(this.roleBook.top(groupId, this.meId) > this.roleBook.top(groupId, memberId)))
      throw new FakeError("Forbidden", "You can only remove members whose highest role is below yours")
    this.removeMemberUnchecked(groupId, memberId)
    this.groupNotice(groupId, { type: "removed", member: id(memberId), banned: false, actor: id(this.meId) })
  }

  /** Takes the member out of the Group (rooms included) and tells people; the caller checked the rights. */
  removeMemberUnchecked(groupId: string, memberId: string) {
    const at = this.members.findIndex((m) => m.groupId === groupId && m.memberId === memberId)
    const target = this.members[at]!
    this.members.splice(at, 1)
    this.putIn.delete(`${groupId} ${memberId}`)
    for (const r of this.rooms.values())
      if (r.groupId === groupId) this.participants.get(r.conversationId)!.delete(memberId)
    this.emit({ _tag: "MemberChanged", member: { ...target, role: "member", joinedAt: this.now() }, removed: true })
    const place = this.places.get(`${memberId} ${groupId}`)
    if (place) this.places.set(`${memberId} ${groupId}`, { ...NO_PLACE, limitMode: place.limitMode })
    this.kinds.sendHome(groupId, memberId)
  }

  leave(groupId: string) {
    const at = this.members.findIndex((m) => m.groupId === groupId && m.memberId === this.meId)
    if (at < 0) throw new FakeError("Forbidden", "Not a member")
    this.members.splice(at, 1)
    for (const r of this.rooms.values())
      if (r.groupId === groupId) this.participants.get(r.conversationId)!.delete(this.meId)
    this.emit({ _tag: "HomeRowRemoved", conversationId: null, groupId: id(groupId) })
    this.kinds.sendHome(groupId, this.meId)
  }

  createLink() {
    const code = `${rand4()}-${rand4()}`
    return {
      code,
      command: `bun packages/connector/src/bin.ts connect http://localhost:4410 ${code}`,
      expiresAt: this.now() + 10 * MIN,
    }
  }

  /** Like T3: Codex has no Auto mode. */
  models(connectorId: string): Array<T3Model> {
    if (!this.connectors.some((c) => c.id === connectorId))
      throw new FakeError("Forbidden", "That computer isn't yours")
    const all: Array<RuntimeMode> = ["approval-required", "auto-accept-edits", "auto", "full-access"]
    return [
      {
        selection: { instanceId: "claudeAgent", model: "claude-opus-5-5" },
        label: "Claude Opus 5.5",
        provider: "Claude",
        runtimeModes: all,
      },
      {
        selection: { instanceId: "claudeAgent", model: "claude-sonnet-5-5" },
        label: "Claude Sonnet 5.5",
        provider: "Claude",
        runtimeModes: all,
      },
      {
        selection: { instanceId: "codex", model: "gpt-sol" },
        label: "GPT Sol",
        provider: "Codex",
        runtimeModes: ["approval-required", "auto-accept-edits", "full-access"],
      },
    ]
  }

  revoke(connectorId: string) {
    const at = this.connectors.findIndex((c) => c.id === connectorId)
    if (at < 0) throw new FakeError("NotFound", "connector")
    this.connectors.splice(at, 1)
    for (const b of this.bots.values())
      if (b.connectorId === connectorId) this.setBotStatus(b.id, "off", "messages wait")
  }

  /** The project's name on one of my computers; null for the Bot's own folder. */
  private projectName(connectorId: string, t3ProjectId: string | null): string | null {
    const connector = this.connectors.find((c) => c.id === connectorId)
    if (!connector) throw new FakeError("Forbidden", "That computer isn't yours")
    if (t3ProjectId === null) {
      if (!connector.capabilities.includes(CAPABILITY_BOT_RECIPES))
        throw new FakeError("Invalid", "Update nawah-connector on this computer")
      return null
    }
    const project = this.projects.get(connectorId)?.find((p) => p.id === t3ProjectId)
    if (!project) throw new FakeError("NotFound", "project")
    return project.name
  }

  createBot(input: {
    connectorId: string
    t3ProjectId: string | null
    handle: string
    displayName: string
    replyIn: Bot["replyIn"]
    chatMode?: Bot["chatMode"] | undefined
    guestAccess?: Bot["guestAccess"] | undefined
    soul?: string | undefined
    instructions?: string | undefined
    runtimeMode: RuntimeMode
    model: ModelSelection | null
    avatar?: Bot["avatar"] | undefined
    kind?: Bot["kind"] | undefined
    homeGroupId?: string | null | undefined
    template?: NewBotTemplate | undefined
  }): Bot {
    const kind = this.kinds.forNew(input)
    const from = input.template ? this.templates.forNew(input.template, input) : null
    const soul = from?.soul ?? input.soul ?? ""
    const instructions = from?.instructions ?? input.instructions ?? ""
    const projectName = this.projectName(input.connectorId, input.t3ProjectId)
    this.filter.check(input.displayName, input.handle)
    if (this.memberByHandle(input.handle)) throw new FakeError("Conflict", `@${input.handle} is taken`)
    const connector = this.connectors.find((c) => c.id === input.connectorId)!
    const bot: Bot = {
      ...BOT_AGENT_DEFAULTS,
      id: id(this.nextId("b")),
      ownerId: id(this.meId),
      handle: input.handle,
      displayName: input.displayName,
      connectorId: connector.id,
      t3ProjectId: id(input.t3ProjectId ?? ""),
      t3ProjectName: projectName ?? "",
      computerName: connector.name,
      replyIn: input.replyIn,
      chatMode: input.chatMode ?? from?.chatMode ?? "threads",
      guestAccess: input.guestAccess ?? "off",
      ...BOT_ACCESS_DEFAULTS,
      ...kind,
      ownFolder: projectName === null,
      soul,
      instructions,
      recipeVersion: soul || instructions ? 1 : 0,
      runtimeMode: input.runtimeMode,
      model: input.model,
      avatar: input.avatar ?? null,
      photoUpdatedAt: null,
      createdAt: this.now(),
    }
    this.botStatus.set(bot.id, { botId: bot.id, state: connector.online ? "idle" : "off", detail: null })
    this.saveBot(bot)
    if (kind.homeGroupId !== null) this.joinGroup(kind.homeGroupId, bot.id)
    const made = this.bots.get(bot.id)!
    return input.template && from ? this.templates.finishNew(made, input.template, from) : made
  }

  /** I allowed the Bots of all my Groups before. */
  answerForGroups() {
    for (const groupId of this.groups.keys()) this.consents.allowGroup(groupId)
  }

  /** Stores the Bot and tells every open client, like the server's `BotService.announce`. */
  saveBot(changed: Bot): Bot {
    const bot = { ...changed, ...consentFields(this, changed) }
    this.bots.set(bot.id, bot)
    this.emit({ _tag: "BotStatusChanged", status: this.botStatus.get(bot.id)!, bot })
    return bot
  }

  /** A patch: a key left out (or undefined) stays. */
  updateBot(botId: string, patch: { readonly [K in keyof BotEdit]?: BotEdit[K] | undefined }) {
    const bot = this.ownBot(botId)
    const given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as BotEdit
    this.kinds.requireOpen(bot.kind, given)
    if (given.displayName !== bot.displayName) this.filter.check(given.displayName)
    const next = { ...bot, ...given }
    // Like the server: the version rises when the soul or the instructions change.
    const edited = next.soul !== bot.soul || next.instructions !== bot.instructions
    return this.saveBot({ ...next, recipeVersion: bot.recipeVersion + (edited ? 1 : 0) })
  }

  moveBot(botId: string, connectorId: string, t3ProjectId: string | null) {
    const bot = this.ownBot(botId)
    const projectName = this.projectName(connectorId, t3ProjectId)
    this.templates.forMove(botId, connectorId, t3ProjectId)
    for (const t of this.turns.values()) if (t.botId === botId) this.stop(t.id)
    const connector = this.connectors.find((c) => c.id === connectorId)!
    this.botStatus.set(botId, { botId: bot.id, state: connector.online ? "idle" : "off", detail: null })
    // Like the server: another computer ends every rule, another project the prefix rules.
    const same = bot.connectorId === connectorId
    const kept =
      same && bot.t3ProjectId === (t3ProjectId ?? "")
        ? this.rules.slice()
        : this.rules.filter((r) => r.botId !== botId || (same && r.match === "exact"))
    const removedRules = this.rules.length - kept.length
    this.rules.splice(0, this.rules.length, ...kept)
    const moved = this.saveBot({
      ...bot,
      connectorId: connector.id,
      computerName: connector.name,
      t3ProjectId: id(t3ProjectId ?? ""),
      t3ProjectName: projectName ?? "",
      ownFolder: projectName === null,
    })
    return { bot: moved, removedRules }
  }

  /** `botId groupId` → the Bot's settings there. */
  private readonly places = new Map<string, Required<PlacePatch>>()

  placeOf(botId: string, groupId: string): Required<PlacePatch> {
    return this.places.get(`${botId} ${groupId}`) ?? NO_PLACE
  }

  placesOf(botId: string): Array<BotGroupPlace> {
    const bot = this.bots.get(botId)
    if (!bot) throw new FakeError("NotFound", "bot")
    const all = this.members
      .filter((m) => m.memberId === (botId as string))
      .map((m): BotGroupPlace => ({
        botId: bot.id,
        groupId: m.groupId,
        groupName: this.groups.get(m.groupId)!.name,
        ...this.placeOf(botId, m.groupId),
        // Only its owner reads what they told it.
        ...(bot.ownerId === this.meId ? {} : { instructions: "" }),
      }))
    const mine = bot.ownerId === this.meId ? all : all.filter((p) => this.managesBots(p.groupId))
    if (bot.ownerId !== this.meId && mine.length === 0) throw new FakeError("Forbidden", "This Bot isn't yours")
    return mine
  }

  private managesBots(groupId: string) {
    return (this.roleBook.groupBits(groupId, this.meId) & bitOf("ManageBots")) !== 0n
  }

  setPlace(botId: string, groupId: string, patch: PlacePatch): BotGroupPlace {
    const place = this.placesOf(botId).find((p) => p.groupId === groupId)
    if (!place) throw new FakeError("Invalid", "This Bot isn't in the Group")
    const { limitMode: _, ...owners } = patch
    if (Object.values(owners).some((v) => v !== undefined) && this.bots.get(botId)!.ownerId !== this.meId)
      throw new FakeError("Forbidden", "Only the Bot's owner can change this")
    if (patch.limitMode !== undefined && !this.managesBots(groupId))
      throw new FakeError("Forbidden", "You need the ManageBots permission to do this")
    this.places.set(`${botId} ${groupId}`, { ...this.placeOf(botId, groupId), ...patch })
    return { ...place, ...patch }
  }

  // ---- Bot access: grants, requests, Activity (a single-person world: the server's rules, the same shapes) ----

  grantsOf(botId: string): Array<BotGrant> {
    this.ownBot(botId)
    return this.grants.filter((g) => g.botId === botId)
  }

  setGrant(botId: string, subjectKind: GrantSubjectKind, subjectId: string, level: GrantLevel): BotGrant {
    this.ownBot(botId)
    if (subjectKind === "person") {
      if (subjectId === this.meId) throw new FakeError("Invalid", "The owner always has full access")
      if (!this.people.has(subjectId)) throw new FakeError("NotFound", "person")
    } else if (!this.groups.has(subjectId)) throw new FakeError("NotFound", "group")
    const grant: BotGrant = {
      botId: id(botId),
      subjectKind,
      subjectId,
      subjectName:
        subjectKind === "person" ? this.people.get(subjectId)!.displayName : this.groups.get(subjectId)!.name,
      level,
      by: id(this.meId),
      createdAt: this.now(),
    }
    const at = this.grants.findIndex(
      (g) => g.botId === botId && g.subjectKind === subjectKind && g.subjectId === subjectId,
    )
    if (at >= 0) this.grants[at] = grant
    else this.grants.push(grant)
    return grant
  }

  removeGrant(botId: string, subjectKind: GrantSubjectKind, subjectId: string) {
    this.ownBot(botId)
    const at = this.grants.findIndex(
      (g) => g.botId === botId && g.subjectKind === subjectKind && g.subjectId === subjectId,
    )
    if (at >= 0) this.grants.splice(at, 1)
  }

  openRequests(): Array<BotRequest> {
    const mine = new Set([...this.bots.values()].filter((b) => b.ownerId === this.meId).map((b) => b.id as string))
    this.expireRequests()
    return this.requests
      .filter((r) => r.state === "open" && mine.has(r.botId))
      .sort((a, b) => b.createdAt - a.createdAt)
  }

  /** Requests open for more than 24 hours are expired, like the server does whenever it reads them. */
  private expireRequests() {
    const t = this.now()
    this.requests.forEach((r, i) => {
      if (r.state === "open" && t - r.createdAt > 24 * 3_600_000)
        this.requests[i] = { ...r, state: "expired", decidedAt: t }
    })
  }

  answerRequest(requestId: string, answer: RequestAnswer): BotRequest {
    const at = this.requests.findIndex((r) => r.id === requestId)
    if (at < 0) throw new FakeError("NotFound", "request")
    const request = this.requests[at]!
    this.ownBot(request.botId)
    this.expireRequests()
    const current = this.requests[at]!
    if (current.state !== "open") throw new FakeError("Conflict", "This request was already answered or has expired")
    const next: BotRequest = {
      ...current,
      state: answer === "decline" ? "declined" : answer === "always" ? "always" : "allowed",
      decidedAt: this.now(),
    }
    this.requests[at] = next
    if (answer === "always") this.setGrant(current.botId, "person", current.personId, "user")
    // Like the server: the notice under the asker's message says how it ended.
    for (const list of this.messages.values())
      for (const m of list)
        if (m.kind === "bot-request" && m.ref === requestId)
          this.replace({ ...m, body: answer === "decline" ? "Declined" : "Allowed" })
    for (const item of this.inbox)
      if (item.requestId === requestId && item.readAt === null) Object.assign(item, { readAt: this.now() })
    return next
  }

  botActivity(botId: string, before: number | null, limit: number): Array<BotActivityItem> {
    this.ownBot(botId)
    return this.activity
      .filter((a) => a.botId === botId && (before === null || a.startedAt < before))
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, limit)
  }

  deleteBot(botId: string) {
    this.ownBot(botId)
    this.bots.delete(botId)
  }

  ownBot(botId: string) {
    const bot = this.bots.get(botId)
    if (!bot) throw new FakeError("NotFound", "bot")
    if (bot.ownerId !== this.meId) throw new FakeError("Forbidden", "Not your Bot")
    return bot
  }

  botsList() {
    return [...this.bots.values()].filter((b) => b.ownerId === this.meId).map((b) => this.botWithStatus(b.id))
  }

  /** A Bot's T3 skills, for the `$` picker: the same few for every Bot, as T3 Code's own skills would list. */
  botSkills(botId: string): Array<BotSkill> {
    if (!this.bots.has(botId)) throw new FakeError("NotFound", "bot")
    return [
      { name: "review", description: "Review the open pull request", place: "project" },
      { name: "code-review", description: "Check a diff against the repo's standards", place: "computer" },
      { name: "deploy", description: "Ship the main branch", place: "project" },
      { name: "diagnose", description: "Find why something is broken or slow", place: "computer" },
    ]
  }

  /** Bots I may @mention as guests here: not members, guest mode on (and, for "groups", their owner shares a Group with me). */
  guestBots(conversationId: string, query: string, limit: number) {
    this.conversation(conversationId)
    const parts = this.participants.get(conversationId)!
    const groupsOf = (who: string) => new Set(this.members.filter((m) => m.memberId === who).map((m) => m.groupId))
    const mine = groupsOf(this.meId)
    const q = query.toLowerCase()
    return [...this.bots.values()]
      .filter((b) => !parts.has(b.id) && b.kind === "everywhere" && b.guestAccess !== "off")
      .filter((b) => b.guestAccess === "everyone" || [...groupsOf(b.ownerId)].some((g) => mine.has(g)))
      .filter((b) => b.handle.startsWith(q) || b.displayName.toLowerCase().startsWith(q))
      .slice(0, limit)
      .map((b) => this.botWithStatus(b.id))
  }

  search(query: string, limit: number) {
    const q = query.trim().toLowerCase().replace(/^@/, "")
    const matches = [...this.people.values()].filter((p) => {
      if (p.id === this.meId || this.blockedMe.has(p.id)) return false
      // A workspace finds only its own people.
      const home = this.myServer().homeGroupId
      if (home !== null && !this.members.some((m) => m.groupId === home && (m.memberId as string) === p.id))
        return false
      const mine = this.contacts.get(p.id)
      return (
        p.handle.includes(q) ||
        p.displayName.toLowerCase().includes(q) ||
        (mine?.name?.toLowerCase().includes(q) ?? false)
      )
    })
    // Someone who hides from search is still found by their exact handle when they have me in their Contacts.
    const shown = matches.filter((p) => this.canSee(p.id, "search") || (p.handle === q && this.theyHaveMe.has(p.id)))
    const contactsFirst = [
      ...shown.filter((p) => this.contacts.has(p.id)),
      ...shown.filter((p) => !this.contacts.has(p.id)),
    ]
    return contactsFirst.slice(0, limit).map((p) => this.personWithStatus(p.id))
  }

  // ---- contacts, privacy and blocks (SPEC permissions §B) ---------------------------------------

  /** My Contacts by the name I see them under, `query` narrowing by that name or the handle. */
  contactsList(query: string | undefined, offset: number, limit: number) {
    const q = query?.trim().toLowerCase()
    const name = (personId: string) =>
      (this.contacts.get(personId)?.name ?? this.people.get(personId)!.displayName).toLowerCase()
    return [...this.contacts.keys()]
      .filter((p) => !q || name(p).includes(q) || this.people.get(p)!.handle.startsWith(q.replace(/^@/, "")))
      .sort((a, b) => name(a).localeCompare(name(b)) || a.localeCompare(b))
      .slice(offset, offset + limit)
      .map((p) => this.personWithStatus(p))
  }

  addContact(personId: string, name: string | null | undefined) {
    if (personId === this.meId) throw new FakeError("Invalid", "You can't add yourself to your Contacts")
    if (!this.people.has(personId) || this.blockedMe.has(personId)) throw new FakeError("NotFound", "person")
    const existing = this.contacts.get(personId)
    if (!existing && this.contacts.size >= MAX_CONTACTS)
      throw new FakeError("Invalid", `You can have ${MAX_CONTACTS} Contacts at most`)
    this.contacts.set(personId, {
      name: name === undefined ? (existing?.name ?? null) : name,
      createdAt: existing?.createdAt ?? this.now(),
    })
    const asked = this.requestWith(personId)
    if (asked?.request?.to === this.meId) this.accept(asked)
    return this.personWithStatus(personId)
  }

  removeContact(personId: string) {
    this.contacts.delete(personId)
  }

  renameContact(personId: string, name: string | null) {
    const existing = this.contacts.get(personId)
    if (!existing) throw new FakeError("NotFound", "contact")
    this.contacts.set(personId, { ...existing, name })
    return this.personWithStatus(personId)
  }

  /** The people I know best, in my Contacts, and one I blocked. */
  friends() {
    for (const who of ["hussein", "zahraa", "mama", "hassan", "omar"])
      this.contacts.set(`p_${who}`, { name: null, createdAt: this.now() })
    this.blocked.set("p_mahdi", this.now())
  }

  /** Somebody I blocked, where we both still are: in #general they speak, are quoted, react and mention me; and they comment. */
  blockSomeone() {
    const who = "p_hassan"
    this.addBlock(who)
    const room = [...this.rooms.values()].find((r) => r.groupId === "g_team" && r.name === "general")!.conversationId
    const say = (authorId: string, body: string, ago: number, threadRootId: string | null = null, place = room) =>
      this.insertMessage({
        conversationId: place,
        authorId,
        body,
        threadRootId,
        createdAt: this.now() - ago * 60_000,
      })
    const first = say(who, "You are all wrong, as always.", 9)
    say(who, `@${this.people.get(this.meId)!.handle} answer me!`, 8)
    const quote = say("p_hussein", "Let's keep it friendly here.", 7)
    this.replyToIds.set(quote.id, first.id)
    const plan = say(this.meId, "The plan for Sunday is in the pinned message.", 6)
    this.replace({
      ...plan,
      reactions: [
        { emoji: "👍", memberIds: [id("p_hussein"), id(who)], sticker: null },
        { emoji: "👎", memberIds: [id(who)], sticker: null },
      ],
    })
    this.emit({ _tag: "Typing", conversationId: id(room), threadRootId: null, memberId: id(who) })
    const channel = this.channels.get("ch_dev").conversationId
    const post = (this.messages.get(channel) ?? []).findLast((m) => m.threadRootId === null)!
    say("p_hussein", "Looking forward to it.", 5, post.id, channel)
    say(who, "Nobody needs this.", 4, post.id, channel)
  }

  /** What a chat holds: `n` photos and a video, files, links and voice messages in my chat with Hussein. */
  shareMedia(n: number) {
    const chat = this.openChat("p_hussein").id
    const now = this.now()
    const add = (at: number, body: string, item: Partial<Media> | null, url = "") => {
      const mediaId = id<Media["id"]>(this.nextId("md"))
      const media = { contentType: "", name: "", size: 0, width: 800, height: 600, durationMs: null, waveform: null }
      if (item) this.media.set(mediaId, { media: { ...media, id: mediaId, ...item } as Media, url })
      this.insertMessage({
        conversationId: chat,
        authorId: at % 2 ? "p_hussein" : this.meId,
        body,
        createdAt: now - (n + 8 - at) * 0.9 * 86_400_000,
        content: item ? { _tag: "media", items: [this.media.get(mediaId)!.media] } : null,
      })
    }
    // Hex: Android's SVG draws `hsl()` black.
    const hills = ["#2f7d5b", "#3b6ea8", "#8a4f7d", "#a8663b", "#4f5d8a", "#5b7d2f"]
    const skies = ["#bfe3f2", "#f7d9b0", "#d9c9f0", "#f2c4c4", "#c4ead0"]
    const scene = (n: number) =>
      `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="${skies[n % skies.length]}"/><circle cx="600" cy="160" r="70" fill="#fff3c4"/><path d="M0 420 L220 240 L420 420 L560 300 L800 460 V600 H0 Z" fill="${hills[n % hills.length]}"/></svg>`)}`
    for (let i = 0; i < n; i++)
      add(i, "", { kind: "image", contentType: "image/svg+xml", name: `photo-${i + 1}.svg` }, scene(i))
    add(n, "", { kind: "video", contentType: "video/mp4", name: "walk.mp4", durationMs: 24_000 })
    add(n + 1, "", {
      kind: "file",
      contentType: "application/pdf",
      name: "Quarterly report with the final numbers.pdf",
      size: 2_516_582,
    })
    add(n + 2, "", { kind: "file", contentType: "text/csv", name: "Packing list.csv", size: 49_152 })
    const waveform = Array.from({ length: 48 }, (_, i) => Math.round(16 + 15 * Math.sin(i * 0.9)))
    add(n + 3, "", { kind: "voice", contentType: "audio/webm", name: "voice.webm", durationMs: 18_000, waveform })
    add(n + 4, "", { kind: "voice", contentType: "audio/webm", name: "voice.webm", durationMs: 42_000, waveform })
    add(n + 5, "The camp I told you about: https://camps.example/quiet-valley", null)
    add(n + 6, "https://kitchen.example/kabsa-for-eight-people and https://city.example/what-to-see-at-night", null)
  }

  /** For long lists: `n` more people in my Contacts, and `n` more posts in Tech Daily, all read. */
  crowd(n: number) {
    const base = this.people.get("p_mahdi")!
    const first = ["Amal", "Basim", "Dana", "Faris", "Huda", "Jana", "Karim", "Lina", "Majid", "Nada", "Rami", "Sara"]
    const last = ["Aziz", "Darwish", "Fahad", "Habib", "Issa", "Jaber", "Khalil", "Nasser", "Qasim", "Salem"]
    for (let i = 0; i < n; i++) {
      const personId = id<Person["id"]>(`p_crowd${i}`)
      const displayName = `${first[i % first.length]} ${last[Math.floor(i / first.length) % last.length]} ${i + 1}`
      this.people.set(personId, { ...base, id: personId, handle: `crowd_${i + 1}`, displayName, photoUpdatedAt: null })
      this.status.set(personId, {
        ...this.status.get("p_mahdi")!,
        personId,
        presence: i % 9 === 0 ? "online" : "offline",
      })
      this.contacts.set(personId, { name: null, createdAt: this.now() })
    }
    this.channels.crowd("ch_tech", n)
  }

  setPrivacy(key: PrivacyKey, rule: PrivacyRule): PrivacySettings {
    const deny = [...new Set(rule.deny)].filter((p) => p !== this.meId)
    const allow = [...new Set(rule.allow)].filter((p) => p !== this.meId && !deny.includes(p))
    if ([...allow, ...deny].some((p) => !this.people.has(p)))
      throw new FakeError("Invalid", "Someone on that list doesn't exist")
    this.myPrivacy = { ...this.myPrivacy, [key]: { base: rule.base, allow, deny } }
    return this.myPrivacy
  }

  setReadReceipts(on: boolean): PrivacySettings {
    this.myPrivacy = { ...this.myPrivacy, readReceipts: on }
    return this.myPrivacy
  }

  /** Newest first. */
  blocksList(offset: number, limit: number) {
    return [...this.blocked.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(offset, offset + limit)
      .map(([p]) => this.personWithStatus(p))
  }

  addBlock(personId: string) {
    if (personId === this.meId) throw new FakeError("Invalid", "You can't block yourself")
    if (!this.people.has(personId)) throw new FakeError("NotFound", "person")
    if (!this.blocked.has(personId) && this.blocked.size >= MAX_BLOCKS)
      throw new FakeError("Invalid", `You can block ${MAX_BLOCKS} people at most`)
    if (!this.blocked.has(personId)) this.blocked.set(personId, this.now())
    const asked = this.requestWith(personId)
    if (asked?.request?.to === this.meId && !this.requestDeleted.has(asked.id)) this.deleteRequest(asked.id)
  }

  removeBlock(personId: string) {
    this.blocked.delete(personId)
  }

  tickPresence() {
    const s = this.status.get("p_hassan")
    if (!s) return
    const presence = s.presence === "online" ? "away" : "online"
    this.status.set("p_hassan", { ...s, presence })
    const seen = this.statusView("p_hassan")
    this.emit({
      _tag: "PresenceChanged",
      memberId: id("p_hassan"),
      presence: seen.presence,
      dnd: seen.dnd,
      dndUntil: null,
      custom: s.custom,
      lastSeen: seen.lastSeen,
    })
  }

  // ---- seed --------------------------------------------------------------------

  /** Two people who never stop: short and long messages, runs, several days, Arabic, reactions and answers. */
  private seedLongChat(count: number) {
    const them = "p_zahraa"
    const chat = this.addConversation("chat", { createdAt: this.now() - 400 * DAY })
    const list: Array<Message> = []
    this.messages.set(chat.id, list)
    for (let i = 0; i < count; i++) {
      const author = i % 7 < 4 || i >= count - 40 ? them : this.meId
      const m = this.insertMessage({
        conversationId: chat.id,
        authorId: author,
        body: `${LONG_LINES[(i * 7) % LONG_LINES.length]!} (${i + 1})`,
        createdAt: this.now() - (count - i) * 9 * MIN,
      })
      if (i % 11 === 0) list[i] = { ...m, reactions: [{ emoji: "👍", memberIds: [id(this.meId)], sticker: null }] }
      if (i % 17 === 5) this.replyToIds.set(m.id, list[i - 3]!.id)
    }
    this.participants
      .get(chat.id)!
      .set(this.meId, list.at(-41)?.seq ?? 0)
      .set(them, list.at(-1)?.seq ?? 0)
  }

  private seed() {
    const t0 = this.now()
    const person = (
      key: string,
      handle: string,
      displayName: string,
      avatarColor: string,
      presence: Status["presence"],
      custom: Status["custom"] = null,
    ) => {
      const p: Person = {
        id: id(`p_${key}`),
        handle,
        displayName,
        avatarColor,
        photoUpdatedAt: null,
        createdAt: t0 - 90 * DAY,
        contact: null,
        deleted: false,
      }
      this.people.set(p.id, p)
      this.status.set(p.id, { personId: p.id, presence, dnd: false, dndUntil: null, custom, lastSeen: null })
      return p.id as string
    }
    const ali = person("ali", "ali", "Ali Al-Shaikh", "#1a8478", "online")
    const hussein = person("hussein", "hussein", "Hussein Al-Hakim", "#2c7dac", "online", {
      emoji: "🚀",
      text: "Shipping v0.9",
    })
    const hassan = person("hassan", "hassan", "Hassan Kareem", "#6c61df", "online")
    const omar = person("omar", "omar", "Omar Haddad", "#b15f26", "away")
    const zahraa = person("zahraa", "zahraa", "Zahraa Ali", "#c04c68", "online")
    const mahdi = person("mahdi", "mahdi", "Mahdi", "#31862f", "offline")
    const mama = person("mama", "mama", "Mama", "#c84e42", "online")
    // Offline people were online once: "last seen today at …" in their header and profile.
    this.lastSeenAt.set(mahdi, t0 - 3 * 60 * 60_000)

    const laptop: Connector = {
      id: id("k_laptop"),
      ownerId: id(ali),
      name: "ali-laptop",
      t3Version: "0.1.16",
      online: true,
      lastSeenAt: t0,
      capabilities: [CAPABILITY_BOT_RECIPES, CAPABILITY_SKILLS, CAPABILITY_BOT_SKILLS],
      createdAt: t0 - 7 * DAY,
    }
    this.connectors.push(laptop)
    this.projects.set(laptop.id, [
      { id: id("t3p_nawah"), name: "nawah", path: "~/code/nawah" },
      { id: id("t3p_shop"), name: "shop", path: "~/code/shop" },
    ])
    const bot = (
      key: string,
      handle: string,
      displayName: string,
      ownerId: string,
      connectorId: string,
      project: string,
      shape: (typeof BOT_AVATARS)[number]["definition"]["id"],
    ) => {
      const b: Bot = {
        ...BOT_AGENT_DEFAULTS,
        id: id(`b_${key}`),
        ownerId: id(ownerId),
        handle,
        displayName,
        connectorId: id(connectorId),
        t3ProjectId: id(`t3p_${project}`),
        t3ProjectName: project,
        computerName: ownerId === ali ? laptop.name : null,
        replyIn: "mention",
        chatMode: "threads",
        guestAccess: "off",
        ...BOT_ACCESS_DEFAULTS,
        runtimeMode: "auto",
        model: null,
        avatar: BOT_AVATARS.find((a) => a.definition.id === shape)!,
        photoUpdatedAt: null,
        createdAt: t0 - 5 * DAY,
      }
      this.bots.set(b.id, { ...b, ...consentFields(this, b) })
      this.botStatus.set(b.id, { botId: b.id, state: "idle", detail: null })
      return b.id as string
    }
    const atlas = bot("atlas", "atlas", "Atlas", ali, laptop.id, "nawah", "cat")
    const reviewer = bot("reviewer", "reviewer", "Codex Reviewer", hussein, "k_hussein", "gateway", "magnifier")

    const at = (agoMs: number) => t0 - agoMs
    const say = (
      c: string,
      author: string,
      body: string,
      ago: number,
      extra: {
        threadRootId?: string
        kind?: MessageKind
        ref?: string
        stickers?: ReadonlyArray<MessageSticker>
      } = {},
    ) => this.insertMessage({ conversationId: c, authorId: author, body, createdAt: at(ago), ...extra })
    const readAll = (c: string, who: string) =>
      this.participants.get(c)!.set(who, this.messages.get(c)?.at(-1)?.seq ?? 0)

    // Nawah Team: two Sections, four rooms
    const team: Group = {
      id: id("g_team"),
      name: "Nawah Team",
      ownerId: id(ali),
      photoUpdatedAt: null,
      createdAt: t0 - 60 * DAY,
    }
    this.groups.set(team.id, team)
    for (const [m, role] of [
      [ali, "owner"],
      [hussein, "admin"],
      [hassan, "member"],
      [omar, "member"],
      [atlas, "member"],
      [reviewer, "member"],
    ] as const) {
      this.members.push({ groupId: team.id, memberId: id(m), role, joinedAt: t0 - 60 * DAY, roleIds: [] })
    }
    const general: Section = { id: id("s_general"), groupId: team.id, name: "General", position: 0 }
    const eng: Section = { id: id("s_eng"), groupId: team.id, name: "Engineering", position: 1 }
    this.sections.set(general.id, general)
    this.sections.set(eng.id, eng)
    const rGeneral = this.addRoom(team.id, "general", general.id, "Anything about the team", "💬")
    const rDesign = this.addRoom(team.id, "design", general.id, "Screens and flows", "🎨")
    const rReleases = this.addRoom(team.id, "releases", eng.id, "Ship log. Atlas and Codex Reviewer live here.", "🚀")
    const rBugs = this.addRoom(team.id, "bugs", eng.id, null)

    const g = rGeneral.conversationId
    // Group notices, as the server writes them.
    const notice = (author: string, event: GroupEvent, ago: number) =>
      say(g, author, JSON.stringify(event), ago, { kind: "system", ref: GROUP_EVENT_REF })
    notice(omar, { type: "joined", member: id(omar) }, 27.5 * HOUR)
    notice(ali, { type: "added", actor: id(ali), member: id(atlas) }, 27.2 * HOUR)
    notice(ali, { type: "role", actor: id(ali), member: id(hussein), role: "Admin", on: true }, 27 * HOUR)
    say(g, hussein, "Morning all. Standup moves to 10:30 today.", 26 * HOUR)
    say(g, hassan, "Works for me 👍", 25.8 * HOUR)
    const plan = say(g, ali, "Plan for this week: finish the web app, then the connector.", 3 * HOUR)
    say(g, omar, "I can take the connector tests.", 2.9 * HOUR, { threadRootId: plan.id })
    say(g, hussein, "I'll review the web PR.", 2.8 * HOUR, { threadRootId: plan.id })
    // Two links with previews: a wide photo leads the first card, a square one sits beside the second's text.
    const banner = (w: number, h: number, a: string, b: string) =>
      `data:image/svg+xml;utf8,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">` +
          `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>` +
          `<rect width="${w}" height="${h}" fill="url(#g)"/><circle cx="${w * 0.72}" cy="${h * 0.4}" r="${h * 0.22}" fill="#fff" opacity=".35"/></svg>`,
      )}`
    const linked = (c: string, author: string, body: string, ago: number, preview: LinkPreview) =>
      Object.assign(say(c, author, body, ago), { linkPreview: preview })
    linked(g, hussein, "Notes on the new composer: https://nawah.dev/blog/composer", 2.7 * HOUR, {
      url: "https://nawah.dev/blog/composer",
      siteName: "Nawah",
      title: "A composer that gets out of the way",
      description: "Live Markdown, mentions, skills and link previews in one pill. How we built the new composer.",
      image: this.addMedia(
        { name: "composer.svg", kind: "image", width: 1200, height: 630 },
        "image/svg+xml",
        0,
        banner(1200, 630, "#3b82f6", "#8b5cf6"),
      ),
    })
    linked(g, hassan, "Effect docs for the cluster bits https://effect.website/docs/cluster", 2.6 * HOUR, {
      url: "https://effect.website/docs/cluster",
      siteName: "effect.website",
      title: "Cluster | Effect Documentation",
      description: "Distributed entities, sharding and durable workflows for Effect applications.",
      image: this.addMedia(
        { name: "effect.svg", kind: "image", width: 200, height: 200 },
        "image/svg+xml",
        0,
        banner(200, 200, "#111827", "#10b981"),
      ),
    })
    // Threads under #general for the sidebar and the Threads list: named, one closed, more than the sidebar shows.
    const thread = (
      c: string,
      author: string,
      body: string,
      ago: number,
      title: string | null,
      replies: ReadonlyArray<readonly [string, string, number]>,
      closed = false,
      read = false,
    ) => {
      const root = say(c, author, body, ago)
      for (const [who, text, when] of replies) say(c, who, text, when, { threadRootId: root.id })
      const now = this.find(root.id)!
      const list = this.messages.get(c)!
      list[list.findIndex((m) => m.id === root.id)] = {
        ...now,
        threadTitle: title,
        ...(closed ? { threadClosedAt: at(ago / 2), threadClosedBy: id(author) } : {}),
      }
      if (read) this.threadReads.set(root.id, this.lastReplySeq.get(root.id) ?? 0)
      return root
    }
    thread(
      g,
      hassan,
      "Onboarding doc: what's missing?",
      6 * HOUR,
      "Onboarding doc",
      [[omar, "Setup for Windows", 5 * HOUR]],
      false,
      true,
    )
    thread(g, omar, "Who has the office keys this week?", 9 * HOUR, null, [[hussein, "Me, until Thursday", 8 * HOUR]])
    thread(
      g,
      hussein,
      "Offsite ideas",
      30 * HOUR,
      "Offsite in March",
      [[hassan, "Somewhere warm 🌴", 29 * HOUR]],
      false,
      true,
    )
    thread(g, zahraa, "Old standup time", 4 * DAY, "Standup time", [[ali, "Moved to 10:30", 4 * DAY - HOUR]], true)
    // Three pins in #general, newest last: Hussein's standup note, Ali's plan, the release checklist.
    const seedPin = (m: Message, by: string, ago: number, noticeAgo: number | null) => {
      this.pinList.push({
        messageId: m.id,
        conversationId: m.conversationId,
        threadRootId: m.threadRootId,
        pinnedAt: at(ago),
        pinnedBy: by,
        owner: null,
      })
      if (noticeAgo === null) return
      const event: GroupEvent = { type: "pinned", actor: id(by), message: m.id, excerpt: messageText(m) }
      say(m.conversationId, by, JSON.stringify(event), noticeAgo, {
        kind: "system",
        ref: GROUP_EVENT_REF,
        ...(m.threadRootId ? { threadRootId: m.threadRootId } : {}),
      })
    }
    const standup = this.messages.get(g)!.find((m) => m.body.startsWith("Morning all"))!
    seedPin(standup, hussein, 25 * HOUR, null)
    seedPin(plan, ali, 2.7 * HOUR, null)
    const checklist = say(
      g,
      hussein,
      "Release checklist: tag, changelog, then deploy the server before the app",
      70 * MIN,
    )
    seedPin(checklist, ali, 65 * MIN, 65 * MIN)
    readAll(g, ali)
    say(g, hassan, "Lunch at 1? 🍕", 40 * MIN)
    say(g, hussein, "@ali can you look at the release notes before lunch?", 25 * MIN)

    const d = rDesign.conversationId
    say(d, hassan, "New list rows are in Figma.", 2 * DAY)
    readAll(d, ali)
    say(d, hassan, "I tightened the spacing on the room sidebar.", 50 * MIN)
    thread(d, hassan, "Sidebar spacing", 45 * MIN, "مراجعة الشريط الجانبي", [
      [ali, "Looks cleaner", 40 * MIN],
      [hassan, "Pushed the tweak", 20 * MIN],
    ])

    const rel = rReleases.conversationId
    say(rel, omar, "v0.8 is out.", 3 * DAY)
    readAll(rel, ali)
    const pr = say(rel, hussein, "@reviewer please review PR #412", 70 * MIN)
    const review = this.insertMessage({
      conversationId: rel,
      threadRootId: pr.id,
      authorId: reviewer,
      body: "Reviewed PR #412: 2 suggestions, no blockers. Want me to merge it?",
      kind: "bot-reply",
      createdAt: at(68 * MIN),
    })
    const pending: Approval = {
      id: id("a_reviewer"),
      botId: id(reviewer),
      turnId: id("t_reviewer"),
      conversationId: id(rel),
      t3RequestId: id("req_1"),
      tool: "Bash",
      summary: "Merge PR #412 into main",
      detail: "gh pr merge 412 --squash",
      questions: null,
      answers: null,
      state: "pending",
      decidedBy: null,
      decidedAt: null,
      createdAt: at(67 * MIN),
      reason: "mode",
      similar: null,
      action: null,
      groupId: null,
    }
    this.approvals.set(pending.id, pending)
    this.botStatus.set(reviewer, { botId: id(reviewer), state: "needs-you", detail: "1 waiting" })
    say(rel, reviewer, "Needs approval", 67 * MIN, { kind: "approval", ref: pending.id, threadRootId: pr.id })
    void review

    const bugs = rBugs.conversationId
    say(bugs, omar, "Checkout test fails about one run in five.", 5 * HOUR)
    readAll(bugs, ali)

    // Alshaikh Family: one room, so it opens straight into it
    const family: Group = {
      id: id("g_family"),
      name: "Alshaikh Family",
      ownerId: id(ali),
      photoUpdatedAt: null,
      createdAt: t0 - 200 * DAY,
    }
    this.groups.set(family.id, family)
    for (const m of [ali, mama, zahraa])
      this.members.push({
        groupId: family.id,
        memberId: id(m),
        role: m === ali ? "owner" : "member",
        joinedAt: t0 - 200 * DAY,
        roleIds: [],
      })
    const rFamily = this.addRoom(family.id, "family", null, null)
    say(rFamily.conversationId, mama, "Dinner on Friday at ours ❤️", 5 * HOUR)
    say(rFamily.conversationId, zahraa, "I'll bring dessert", 4 * HOUR)

    // Book Club: Zahraa's Group, where Ali is a plain member (no admin actions)
    const book: Group = {
      id: id("g_book"),
      name: "Book Club",
      ownerId: id(zahraa),
      photoUpdatedAt: null,
      createdAt: t0 - 30 * DAY,
    }
    this.groups.set(book.id, book)
    for (const m of [zahraa, ali])
      this.members.push({
        groupId: book.id,
        memberId: id(m),
        role: m === zahraa ? "owner" : "member",
        joinedAt: t0 - 30 * DAY,
        roleIds: [],
      })
    const rBooks = this.addRoom(book.id, "books", null, null)
    this.addRoom(book.id, "picks", null, null)
    say(rBooks.conversationId, zahraa, "Next up: Season of Migration to the North", 20 * DAY)
    readAll(rBooks.conversationId, ali)

    // Room kinds: Announcements (only who holds SendMessages posts) and a Forum of Posts with tags.
    const news = this.addRoom(team.id, "news", general.id, "Team news", null, "announcements")
    this.roleBook.makeAnnouncements(news)
    const hello = say(news.conversationId, ali, "v0.9 ships on Thursday. Release notes are in #releases. 🚀", 5 * HOUR)
    say(news.conversationId, hussein, "Office closed on Sunday.", 2 * HOUR)
    say(news.conversationId, hassan, "Nice! 🎉", 4.5 * HOUR, { threadRootId: hello.id })
    readAll(news.conversationId, ali)
    const bookNews = this.addRoom(book.id, "news", null, "From the organisers", null, "announcements")
    this.roleBook.makeAnnouncements(bookNews)
    say(bookNews.conversationId, zahraa, "Meeting moves to Thursday 8 pm. Bring your copy 📚", 3 * HOUR)
    say(bookNews.conversationId, zahraa, "New rule: no spoilers past chapter 5 in #books.", 50 * MIN)

    const tags: Array<RoomTag> = [
      { id: "tg_question", name: "Question" },
      { id: "tg_bug", name: "Bug" },
      { id: "tg_idea", name: "Idea" },
      { id: "tg_solved", name: "Solved ✓" },
    ]
    const help = this.addRoom(team.id, "help-desk", eng.id, "Ask for help: one Post per topic", null, "forum", tags)
    const hc = help.conversationId
    const post = (
      author: string,
      title: string,
      body: string,
      ago: number,
      tagIds: ReadonlyArray<string>,
      replies: ReadonlyArray<readonly [string, string, number]>,
      read = true,
    ) => {
      const root = say(hc, author, body, ago)
      const list = this.messages.get(hc)!
      const at0 = list.findIndex((m) => m.id === root.id)
      list[at0] = { ...root, threadTitle: title, tags: tagIds, lastReplyAt: root.createdAt }
      for (const [who, text, when] of replies) say(hc, who, text, when, { threadRootId: root.id })
      if (read) this.threadReads.set(root.id, this.lastReplySeq.get(root.id) ?? 0)
    }
    post(
      omar,
      "Ideas for the offsite 🎉",
      "Drop your ideas here, one per reply.",
      2 * DAY,
      ["tg_idea"],
      [
        [hassan, "A hike, then dinner", 30 * HOUR],
        [hussein, "Board games night", 26 * HOUR],
      ],
    )
    post(
      hussein,
      "How do I join the Bot beta?",
      "Is there a sign-up form?",
      5 * HOUR,
      ["tg_question", "tg_solved"],
      [[ali, "Ask me and I'll add you", 4 * HOUR]],
    )
    post(
      hassan,
      "Photos don't load on Android",
      "Only grey boxes in #design since this morning.",
      70 * MIN,
      ["tg_bug"],
      [
        [omar, "Same here on a Pixel", 40 * MIN],
        [atlas, "I traced it to the media proxy, fix incoming.", 4 * MIN],
      ],
      false,
    )
    readAll(hc, ali)

    // Chats and the Atlas Bot chat
    const chatH = this.addConversation("chat", { createdAt: at(30 * DAY) })
    this.participants.get(chatH.id)!.set(ali, 0).set(hussein, 0)
    say(chatH.id, hussein, "Did you see the new approval card?", DAY + HOUR)
    say(chatH.id, ali, "Yes, it reads well.", DAY)
    // Stickers: one sent big, two inside text with a sticker reaction, one with a sound, a private pack's, a pack link.
    const art = this.stickers.seed({ hussein, omar, zahraa, team: team.id })
    const big = (author: string, sticker: Sticker, ago: number) =>
      say(chatH.id, author, sticker.tags[0]!, ago, {
        stickers: [{ sticker, start: 0, end: sticker.tags[0]!.length }],
      })
    const [square, laughing, ball] = art.shapes.stickers
    big(hussein, art.jellies.stickers[1]!, 5 * HOUR)
    const shipped = `Shipped ${square!.tags[0]} and it only took a week ${ball!.tags[0]}`
    Object.assign(
      say(chatH.id, hussein, shipped, 4.9 * HOUR, {
        stickers: [square!, ball!].map((sticker) => {
          const start = shipped.indexOf(sticker.tags[0]!)
          return { sticker, start, end: start + sticker.tags[0]!.length }
        }),
      }),
      {
        reactions: [
          { emoji: square!.tags[0]!, memberIds: [id(ali)], sticker: square! },
          { emoji: "🔥", memberIds: [id(ali)], sticker: null },
        ],
      },
    )
    big(ali, laughing!, 4.8 * HOUR)
    big(hussein, art.own.stickers[0]!, 4.7 * HOUR)
    say(chatH.id, hussein, `My plants too: https://nawah.dev/stickers/${art.plants.id}`, 4.6 * HOUR)
    const st = this.storyBook.seed({ ali, hussein, hassan, zahraa, mama, omar, team: team.id })
    this.insertMessage({
      conversationId: chatH.id,
      authorId: ali,
      body: "Where is this?! 😍",
      story: refOf(st.hussein1),
      createdAt: at(90 * MIN),
    })
    say(chatH.id, hussein, "Wadi Hanifa, right after the offsite", 80 * MIN)
    readAll(chatH.id, ali)
    say(chatH.id, hussein, "Pushed the fix for the reconnect bug.", 12 * MIN)

    const chatMama = this.addConversation("chat", { createdAt: at(300 * DAY) })
    this.participants.get(chatMama.id)!.set(ali, 0).set(mama, 0)
    say(chatMama.id, mama, "Did you eat? 🙂", 2 * HOUR)
    const mine = this.storyBook.feed().mine.stories[0]!
    this.insertMessage({
      conversationId: chatMama.id,
      authorId: mama,
      body: "",
      story: refOf(mine, "❤️"),
      createdAt: at(100 * MIN),
    })
    const chatOmar = this.addConversation("chat", { createdAt: at(20 * DAY) })
    this.participants.get(chatOmar.id)!.set(ali, 0).set(omar, 0)
    this.insertMessage({
      conversationId: chatOmar.id,
      authorId: ali,
      body: "Congrats 🎉",
      story: refOf(st.omarOld),
      createdAt: at(3 * DAY - HOUR),
    })
    say(chatOmar.id, omar, "Thanks! Starting Sunday", 3 * DAY - 2 * HOUR)
    readAll(chatOmar.id, ali)
    readAll(chatMama.id, ali)

    // A former group chat: migrated into a one-room Group where every person is admin
    const tripGroup: Group = {
      id: id("g_trip"),
      name: "Weekend trip 🏕️",
      ownerId: id(ali),
      photoUpdatedAt: null,
      createdAt: at(10 * DAY),
    }
    this.groups.set(tripGroup.id, tripGroup)
    for (const m of [ali, zahraa, mahdi, hussein])
      this.members.push({ groupId: tripGroup.id, memberId: id(m), role: "admin", joinedAt: at(10 * DAY), roleIds: [] })
    const trip = this.addRoom(tripGroup.id, "general", null, null).conversationId
    say(trip, zahraa, "Who's bringing the tent?", 3 * HOUR)
    say(trip, mahdi, "Me!", 2.5 * HOUR)

    const atlasChat = this.addConversation("bot-chat", { botId: atlas, createdAt: at(5 * DAY) })
    this.participants.get(atlasChat.id)!.set(ali, 0).set(atlas, 0)
    const askedAtlas = say(atlasChat.id, ali, "What does the reconnect code do on a dropped socket?", 2 * DAY)
    this.insertMessage({
      conversationId: atlasChat.id,
      threadRootId: askedAtlas.id,
      authorId: atlas,
      body: "It retries with backoff from 1 s to 30 s, gets a fresh ticket each time, then refetches the home list and the open conversation.",
      kind: "bot-reply",
      createdAt: at(2 * DAY - MIN),
    })
    // An approval Ali answered earlier: after a reload it must still read as decided.
    const allowed: Approval = {
      id: id("a_atlas_old"),
      botId: id(atlas),
      turnId: id("t_atlas_old"),
      conversationId: atlasChat.id,
      t3RequestId: id("req_0"),
      tool: "Bash",
      summary: "Read the reconnect tests",
      detail: "cat src/client/real.test.ts",
      questions: null,
      answers: null,
      state: "allowed",
      decidedBy: id(ali),
      decidedAt: at(2 * DAY - 4 * MIN),
      createdAt: at(2 * DAY - 3 * MIN),
      reason: "mode",
      similar: null,
      action: null,
      groupId: null,
    }
    this.approvals.set(allowed.id, allowed)
    say(atlasChat.id, atlas, "Allowed", 2 * DAY - 3 * MIN, {
      kind: "approval",
      ref: allowed.id,
      threadRootId: askedAtlas.id,
    })
    // The Atlas thread's own pin: the answer Ali wants to keep at hand.
    const atlasAnswer = this.messages.get(atlasChat.id)!.find((m) => m.kind === "bot-reply")!
    seedPin(atlasAnswer, ali, 2 * DAY - 2 * MIN, 2 * DAY - 2 * MIN)
    readAll(atlasChat.id, ali)

    // Bot access: anyone may chat with Hussein's reviewer.
    const codex = { ...this.bots.get(reviewer)!, model: { instanceId: "codex", model: "gpt-5.5" } }
    this.bots.set(reviewer, {
      ...codex,
      ...consentFields(this, codex),
      privacyUrl: "https://hussein.example/reviewer/privacy",
      chatAccess: "everyone",
      soul: "You are a precise, kind code reviewer.",
      instructions: "Review the change you are pointed at. Lead with what could break.",
      recipeVersion: 2,
    })
    // Omar asked to use Atlas in #bugs; Ali's Inbox has the request.
    const asked = say(bugs, omar, "@atlas can you look at the flaky checkout test?", 40 * MIN)
    const request: BotRequest = {
      id: id("br_omar"),
      botId: id(atlas),
      personId: id(omar),
      personName: "Omar Haddad",
      conversationId: id(bugs),
      triggerMessageId: asked.id,
      state: "open",
      createdAt: at(40 * MIN),
      decidedAt: null,
    }
    this.requests.push(request)
    say(bugs, atlas, "Asked Ali Al-Shaikh to use @atlas", 40 * MIN, { kind: "bot-request", ref: request.id })
    this.inbox.push({
      id: id("i_request"),
      personId: id(ali),
      kind: "bot-request",
      actorId: id(omar),
      conversationId: id(bugs),
      messageId: null,
      approvalId: null,
      requestId: request.id,
      groupId: id(team.id),
      pin: false,
      notice: null,
      caseId: null,
      preview: "Omar Haddad asks to use @atlas",
      createdAt: at(40 * MIN),
      readAt: null,
    })
    this.grants.push({
      botId: id(atlas),
      subjectKind: "person",
      subjectId: hussein,
      subjectName: "Hussein Al-Hakim",
      level: "trusted",
      by: id(ali),
      createdAt: at(3 * DAY),
    })
    for (const [n, who, name, where, ranOn, ago, mins] of [
      [1, hussein, "Hussein Al-Hakim", "#releases", "owner", 3 * HOUR, 4],
      [2, hassan, "Hassan Kareem", "a Chat", "asker", 6 * HOUR, 12],
      [3, hussein, "Hussein Al-Hakim", "#general", "owner", DAY, 2],
    ] as const)
      this.activity.push({
        turnId: id(`t_act${n}`),
        botId: id(atlas),
        personId: id(who),
        personName: name,
        where,
        state: "done",
        ranOn,
        t3ThreadId: ranOn === "owner" ? id(`t3t_act${n}`) : null,
        startedAt: at(ago),
        endedAt: at(ago - mins * MIN),
      })

    const mention = this.mainFlow(g).at(-1)!
    this.inbox.push({
      id: id("i_seed1"),
      personId: id(ali),
      kind: "mention",
      actorId: id(hussein),
      conversationId: id(g),
      messageId: mention.id,
      approvalId: null,
      requestId: null,
      groupId: id(team.id),
      pin: false,
      notice: null,
      caseId: null,
      preview: mention.body,
      createdAt: mention.createdAt,
      readAt: null,
    })
    void omar
  }
}

const LONG_LINES = [
  "Morning!",
  "Can you send me the photos from Friday?",
  "The train is ten minutes late again, so I will walk from the old station and meet everyone at the corner.",
  "Yes",
  "هل وصلت الرسالة؟ سأكون هناك بعد الظهر إن شاء الله",
  "I read the whole thing twice. The first part is good, the second part needs an example, and the last page can go: nobody will miss it, and the text gets easier to read without it.",
  "Ok 👍",
  "Dinner at eight?",
  "تمام",
  "Two things:\n- bring the charger\n- call Mama",
] as const

const activity = (row: HomeRow) =>
  row.type === "group" ? row.lastActivityAt : (row.lastMessage?.createdAt ?? row.conversation.createdAt)

/** What a message says to see a turn end badly, and the server's line about it. */
const ENDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bfail\b/i, "Failed: The page asks for a sign-in"],
  [/\blimit\b/i, "Failed: Claude AI usage limit reached"],
  [/\brestart\b/i, "Interrupted: the server restarted."],
  [/\bgo offline\b/i, "Interrupted: your computer went offline."],
  [/\bno start\b/i, "Couldn't start this turn: T3 Code didn't answer"],
]

const words = (text: string) => text.match(/\S+\s*/g) ?? []

const rand4 = () => Math.random().toString(36).slice(2, 6).toUpperCase()

const cannedReply = (body: string, name: string) => {
  if (/\?\s*$/.test(body)) return `Good question. ${name} will check and get back to you.`
  if (/thanks|thank you/i.test(body)) return "Any time 🙌"
  return "Sounds good 👍"
}

/** The fake Bot's page: a small report, and a script that shows the sandbox holding (no parent DOM, no network). */
export const SAMPLE_PAGE = `<!doctype html>
<html><head><title>Test report</title>
<style>
  body { font: 14px/1.5 system-ui, sans-serif; margin: 16px; }
  h1 { font-size: 18px; margin: 0 0 12px; }
  .bar { display: flex; align-items: center; gap: 8px; margin: 6px 0; }
  .bar span:first-child { width: 72px; }
  .bar i { display: block; height: 14px; border-radius: 4px; background: #3b82f6; }
  .bar.fail i { background: #ef4444; }
  #probe { margin-top: 12px; font-size: 12px; opacity: .75; }
</style></head>
<body>
  <h1>Checkout tests</h1>
  <div class="bar"><span>Passed</span><i style="width: 210px"></i><b>42</b></div>
  <div class="bar fail"><span>Failed</span><i style="width: 5px"></i><b>1</b></div>
  <div class="bar"><span>Skipped</span><i style="width: 15px"></i><b>3</b></div>
  <p id="probe">Sandbox: checking…</p>
  <script>
    const out = []
    try { parent.document.title; out.push("parent DOM readable") } catch { out.push("parent DOM blocked") }
    try { document.cookie; out.push("cookies readable") } catch { out.push("cookies blocked") }
    fetch("https://example.com").then(
      () => out.push("network open"),
      () => out.push("network blocked"),
    ).finally(() => { document.getElementById("probe").textContent = "Sandbox: " + out.join(", ") })
  </script>
</body></html>`
