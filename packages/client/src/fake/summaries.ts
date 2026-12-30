// The fake server's Bot summaries: every SummaryRpcs handler with the owner checks and limits of
// specs/bot-summaries/SPEC.md. One viewer (me), so "one person's" private messages are simply mine. No Bot reads
// anything here: the readings are written below, and follow-ups get canned answers.
import {
  type Bot,
  type BotChannelPlace,
  type ChannelStory,
  type ChatRef,
  chatRefKey,
  type DailyStory,
  type DailyStorySettings,
  DEFAULT_READING_MIN,
  DEFAULT_READINGS_PER_DAY,
  type Folder,
  GROUP_EVENT_REF,
  type GroupSummaries,
  MAX_ASK_LENGTH,
  MAX_EXCEPTION_LENGTH,
  type Message,
  type MuteExceptions,
  type MySummaries,
  type NowLine,
  type PrivateContent,
  type PrivateMessage,
  type ReadingItem,
  type ReadingItemKind,
  type ReadsForMe,
  type ReadsForMeState,
  type ReadTarget,
  type SummaryEvent,
} from "@nawah/contracts"
import { homeRowRef, inFolder } from "../folders.ts"
import { timeLabel } from "../select.ts"
import { followsTopic } from "./channels.ts"
import { FakeError, type FakeDb } from "./db.ts"

const id = <T>(s: string | null) => s as T
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

type GroupChoice = Pick<GroupSummaries, "enabled" | "minMessages" | "perDay" | "followUps" | "adminOff">
type MyChoice = Pick<MySummaries, "topics" | "nowLine" | "dailyStory">
/** `undefined` too: a left-out key as the RPC decodes it. */
type Patch<T> = { readonly [K in keyof T]?: T[K] | undefined }
type ChannelPatch = Patch<Omit<BotChannelPlace, "botId" | "channelId" | "channelName">>

const GROUP_DEFAULT: GroupChoice = {
  enabled: false,
  minMessages: DEFAULT_READING_MIN,
  perDay: DEFAULT_READINGS_PER_DAY,
  followUps: true,
  adminOff: false,
}
const MINE_DEFAULT: MyChoice = { topics: true, nowLine: true, dailyStory: true }

/** The last reading of one conversation. */
interface Reading {
  readonly botId: string
  readonly now: Pick<NowLine, "text" | "needsMe" | "due">
  readonly throughSeq: number
  items: Array<Omit<ReadingItem, "chatName">>
}

/** The keys a patch really carries. */
const given = <T extends object>(patch: T) =>
  Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<{
    [K in keyof T]: Exclude<T[K], undefined>
  }>

export class FakeSummaries {
  private readonly listeners = new Set<(e: SummaryEvent) => void>()
  /** The Groups I am in. */
  private readonly inside = new Set<string>()
  /** `botId groupId` → the owner's settings there. */
  private readonly groups = new Map<string, GroupChoice>()
  private readonly personal = new Map<string, MyChoice>()
  readonly readings = new Map<string, Reading>()
  /** Mine, in the order they were made. */
  private privates: Array<PrivateMessage> = []
  /** conversationId → the reading whose topics I closed: they don't come back until the next one. */
  private readonly closedTopics = new Map<string, Reading>()
  /** clientId → the question it made, kept when that is closed. */
  private readonly byClient = new Map<string, PrivateMessage["id"]>()
  /** Questions with "fail" in them fail the first time, so the failed state and Try again can be seen. */
  private readonly failedOnce = new Set<string>()
  private reads: ReadsForMe = { botId: null, reads: [], never: [] }
  /** DM → the people whose own Bot reads it. */
  private readonly otherReaders = new Map<string, ReadonlyArray<string>>()
  private readonly exceptions = new Map<string, MuteExceptions>()
  private daySettings: DailyStorySettings = { morning: "08:00", evening: "18:00", timeZone: "UTC" }
  private dayViewed: string | null = null
  private readonly channelPlaces = new Map<string, Omit<BotChannelPlace, "botId" | "channelId" | "channelName">>()
  private stories: Array<ChannelStory> = []

  constructor(private readonly db: FakeDb) {
    // A source that is edited or deleted takes its items along; a Bot that leaves a Group, everything it read there.
    db.listen((e) => {
      if (e._tag === "MessageUpserted" && (e.message.deletedAt !== null || e.message.editedAt !== null))
        this.dropSource(e.message)
      // I joined a Group that a Bot reads.
      if (e._tag === "HomeRowUpserted" && e.row.type === "group") {
        const { id: groupId } = e.row.group
        const joined = !this.inside.has(groupId)
        this.inside.add(groupId)
        if (joined && this.groupReader(groupId)) this.changed("group-settings")
      }
      if (e._tag === "HomeRowRemoved" && e.groupId !== null) this.inside.delete(e.groupId)
      if (e._tag === "MemberChanged" && e.removed && db.bots.has(e.member.memberId)) {
        this.groups.delete(`${e.member.memberId} ${e.member.groupId}`)
        this.forgetReadings(e.member.groupId, e.member.memberId)
      }
    })
  }

  // ---- plumbing ---------------------------------------------------------------------------------------------------

  listen(f: (e: SummaryEvent) => void) {
    this.listeners.add(f)
    return () => this.listeners.delete(f)
  }

  private emit(e: SummaryEvent) {
    for (const f of this.listeners) f(e)
  }

  private changed(what: Extract<SummaryEvent, { _tag: "Changed" }>["what"]) {
    this.emit({ _tag: "Changed", what })
  }

  private requireOn() {
    if (this.db.serverRules.summaries === "off") throw new FakeError("Forbidden", "This server has summaries off")
  }

  /** `NAWAH_SUMMARIES=groups`: nobody's own Bot reads for them. */
  private requireForMe() {
    this.requireOn()
    if (this.db.serverRules.summaries !== "on")
      throw new FakeError("Forbidden", "On this server Bots summarize Groups only")
  }

  private canSee(conversationId: string) {
    return this.db.participants.get(conversationId)?.has(this.db.meId) === true
  }

  /** Throws like any other read of a conversation I'm not in. */
  private requireConversation(conversationId: string) {
    return this.db.conversationInfo(conversationId).conversation
  }

  private flow(conversationId: string) {
    return (this.db.messages.get(conversationId) ?? []).filter((m) => m.threadRootId === null || m.alsoSentToRoom)
  }

  private lastRead(conversationId: string) {
    return this.db.participants.get(conversationId)?.get(this.db.meId) ?? 0
  }

  private unread(conversationId: string) {
    const last = this.lastRead(conversationId)
    return this.flow(conversationId).filter(
      (m) => m.seq > last && m.authorId !== this.db.meId && m.kind !== "bot-step" && m.ref !== GROUP_EVENT_REF,
    ).length
  }

  private chatName(conversationId: string) {
    const c = this.db.conversations.get(conversationId)
    if (c?.groupId) return this.db.groups.get(c.groupId)?.name ?? ""
    const other = [...(this.db.participants.get(conversationId)?.keys() ?? [])].find((m) => m !== this.db.meId)
    return this.db.people.get(other ?? "")?.displayName ?? ""
  }

  private item(i: Omit<ReadingItem, "chatName">): ReadingItem {
    return { ...i, chatName: this.chatName(i.conversationId) }
  }

  // ---- who reads what ---------------------------------------------------------------------------------------------

  private choice(botId: string, groupId: string): GroupChoice {
    return this.groups.get(`${botId} ${groupId}`) ?? GROUP_DEFAULT
  }

  private inGroup(memberId: string, groupId: string) {
    return this.db.members.some((m) => m.groupId === groupId && m.memberId === memberId)
  }

  /** The one Bot that reads the Group now. */
  private groupReader(groupId: string): Bot | null {
    for (const [key, c] of this.groups) {
      const [botId, g] = key.split(" ") as [string, string]
      if (g === groupId && c.enabled && !c.adminOff && this.inGroup(botId, groupId))
        return this.db.bots.get(botId) ?? null
    }
    return null
  }

  private readerOf(conversationId: string): Bot | null {
    const c = this.db.conversations.get(conversationId)
    if (c?.groupId) return this.groupReader(c.groupId)
    return c?.kind === "chat" && this.db.serverRules.summaries === "on" && this.readsDm(this.reads, conversationId)
      ? (this.db.bots.get(this.reads.botId ?? "") ?? null)
      : null
  }

  private my(groupId: string): MyChoice {
    return this.personal.get(groupId) ?? MINE_DEFAULT
  }

  /** The readings I get something from, with the Bot that made each still reading there. */
  private myReadings() {
    return [...this.readings].filter(
      ([conversationId, r]) => this.canSee(conversationId) && this.readerOf(conversationId)?.id === r.botId,
    )
  }

  // ---- the chat list ----------------------------------------------------------------------------------------------

  private line(conversationId: string): NowLine | null {
    const r = this.myReadings().find(([c]) => c === conversationId)?.[1]
    const groupId = this.db.conversations.get(conversationId)?.groupId
    if (!r || (groupId && !this.my(groupId).nowLine)) return null
    return { conversationId: id(conversationId), throughSeq: r.throughSeq, ...r.now }
  }

  nowLines(): Array<NowLine> {
    this.requireOn()
    return [...this.readings.keys()].flatMap((c) => this.line(c) ?? [])
  }

  private emitLines(conversationIds: Iterable<string>) {
    for (const c of conversationIds)
      if (this.canSee(c)) this.emit({ _tag: "NowLineChanged", conversationId: id(c), line: this.line(c) })
  }

  private readIn(groupId: string) {
    return [...this.readings.keys()].filter((c) => this.db.conversations.get(c)?.groupId === groupId)
  }

  private forgetReadings(groupId: string, botId: string) {
    for (const c of this.readIn(groupId)) if (this.readings.get(c)!.botId === botId) this.forgetReading(c)
  }

  private forgetReading(conversationId: string) {
    this.readings.delete(conversationId)
    for (const p of this.privates.filter((x) => x.conversationId === conversationId)) this.remove(p)
    this.emitLines([conversationId])
  }

  private dropSource(m: Message) {
    const r = this.readings.get(m.conversationId)
    if (!r?.items.some((i) => i.messageId === m.id)) return
    r.items = r.items.filter((i) => i.messageId !== m.id)
    for (const p of this.privates) {
      if (p.content._tag !== "topics") continue
      const items = p.content.items.filter((i) => i.messageId !== m.id)
      if (items.length === p.content.items.length) continue
      if (items.length === 0) this.remove(p)
      else this.put({ ...p, content: { ...p.content, items } })
    }
  }

  // ---- private messages -------------------------------------------------------------------------------------------

  private put(m: PrivateMessage) {
    const at = this.privates.findIndex((x) => x.id === m.id)
    this.privates = at >= 0 ? this.privates.map((x, i) => (i === at ? m : x)) : [...this.privates, m]
    this.emit({ _tag: "PrivateMessageUpserted", message: m })
    return m
  }

  private remove(m: PrivateMessage) {
    this.privates = this.privates.filter((x) => x.id !== m.id)
    this.emit({ _tag: "PrivateMessageRemoved", id: m.id, conversationId: m.conversationId })
  }

  private make(conversationId: string, bot: Bot, afterSeq: number, content: PrivateContent): PrivateMessage {
    return {
      id: id(this.db.nextId("pm")),
      conversationId: id(conversationId),
      botId: bot.id,
      botName: bot.displayName,
      ownerId: bot.ownerId,
      ownerName: this.db.people.get(bot.ownerId)?.displayName ?? "",
      afterSeq,
      content,
      createdAt: this.db.now(),
    }
  }

  /** Mine there. Like the server, asking also makes the "topics" message when 30 or more wait. */
  list(conversationId: string): Array<PrivateMessage> {
    this.requireOn()
    const c = this.requireConversation(conversationId)
    const reading = this.readings.get(conversationId)
    const bot = this.readerOf(conversationId)
    const wanted = c.groupId === null || this.my(c.groupId).topics
    const unread = this.unread(conversationId)
    const closed = this.closedTopics.get(conversationId) === reading
    if (reading && bot && wanted && !closed && unread >= DEFAULT_READING_MIN) {
      const afterSeq = this.lastRead(conversationId)
      const old = this.privates.find((p) => p.conversationId === conversationId && p.content._tag === "topics")
      const items = reading.items
        .filter((i) => (this.db.find(i.messageId)?.seq ?? 0) > afterSeq)
        .map((i) => this.item(i))
      if (old?.afterSeq !== afterSeq) {
        if (old) this.remove(old)
        if (items.length > 0) this.put(this.make(conversationId, bot, afterSeq, { _tag: "topics", items, unread }))
      }
    }
    return this.privates.filter((p) => p.conversationId === conversationId)
  }

  close(privateId: string) {
    this.requireOn()
    const m = this.privates.find((p) => p.id === privateId)
    if (!m || !this.canSee(m.conversationId)) throw new FakeError("NotFound", "private message")
    const reading = this.readings.get(m.conversationId)
    if (m.content._tag === "topics" && reading) this.closedTopics.set(m.conversationId, reading)
    this.remove(m)
  }

  ask(conversationId: string, botId: string, clientId: string, text: string): PrivateMessage {
    this.requireOn()
    const c = this.requireConversation(conversationId)
    const first = this.byClient.get(clientId)
    if (first !== undefined) {
      const m = this.privates.find((p) => p.id === first)
      if (!m) throw new FakeError("Conflict", "You closed this question")
      return m
    }
    const question = text.trim()
    if (question === "" || question.length > MAX_ASK_LENGTH)
      throw new FakeError("Invalid", `A question has 1 to ${MAX_ASK_LENGTH} characters`)
    const bot = this.readerOf(conversationId)
    if (!bot) throw new FakeError("Invalid", "No Bot reads this chat")
    if (bot.id !== botId) throw new FakeError("Invalid", "Another Bot reads this Group now. Ask your question again")
    if (c.groupId && !this.choice(bot.id, c.groupId).followUps)
      throw new FakeError("Invalid", "The Bot's owner turned follow-ups off here")
    const asked = this.put(
      this.make(conversationId, bot, this.db.messages.get(conversationId)?.at(-1)?.seq ?? 0, {
        _tag: "answer",
        question,
        answer: null,
        sources: [],
        failed: false,
      }),
    )
    this.byClient.set(clientId, asked.id)
    setTimeout(() => {
      // Closed while the Bot was at it: the answer goes nowhere.
      if (this.privates.some((p) => p.id === asked.id))
        this.put({ ...asked, content: { _tag: "answer", question, ...this.answer(conversationId, question) } })
    }, 2500 * this.db.delay)
    return asked
  }

  private answer(conversationId: string, question: string) {
    if (/\bfail\b/i.test(question) && !this.failedOnce.has(question)) {
      this.failedOnce.add(question)
      return { answer: null, sources: [], failed: true }
    }
    const reading = this.readings.get(conversationId)!
    const about = /log ?in|sign/i.test(question)
    const items = about ? reading.items.filter((i) => /login/i.test(i.title)) : reading.items.slice(0, 2)
    const from = items.flatMap((i) => this.db.find(i.messageId) ?? [])
    // "Tested on web": the message right after the fix.
    const next = about && from[0] ? this.flow(conversationId).find((m) => m.seq === from[0]!.seq + 1) : undefined
    return {
      answer:
        about && from.length > 0
          ? "The sign-in token wasn't renewed on Android. Zahraa pushed a fix and Hassan tested it on web. Nobody has tested Android yet."
          : `${reading.now.text}. I found nothing else about that in the messages you can read here.`,
      sources: [...from, ...(next ? [next] : [])].map((m) => ({
        messageId: m.id,
        seq: m.seq,
        threadRootId: m.threadRootId,
        label: `${this.db.people.get(m.authorId)?.displayName.split(" ")[0] ?? ""}, ${timeLabel(m.createdAt)}`,
      })),
      failed: false,
    }
  }

  // ---- settings in a Group ----------------------------------------------------------------------------------------

  private managesBots(groupId: string) {
    return (
      this.inGroup(this.db.meId, groupId) &&
      this.db.roleBook.groupPermissions(groupId, this.db.meId).includes("ManageBots")
    )
  }

  private setting(botId: string, groupId: string): GroupSummaries {
    return { botId: id(botId), groupId: id(groupId), ...this.choice(botId, groupId) }
  }

  /** The owner's in every Group of the Bot; like `bots.places`, an admin gets the Groups whose Bots they manage. */
  groupSettings(botId: string): Array<GroupSummaries> {
    this.requireOn()
    const bot = this.db.bots.get(botId)
    if (!bot) throw new FakeError("NotFound", "bot")
    const all = this.db.members.filter((m) => m.memberId === (botId as string)).map((m) => m.groupId as string)
    const mine = bot.ownerId === this.db.meId ? all : all.filter((g) => this.managesBots(g))
    if (bot.ownerId !== this.db.meId && mine.length === 0) throw new FakeError("Forbidden", "Not your Bot")
    return mine.map((g) => this.setting(botId, g))
  }

  setGroupSettings(botId: string, groupId: string, raw: Patch<GroupChoice>): GroupSummaries {
    this.requireOn()
    const bot = this.db.bots.get(botId)
    if (!bot) throw new FakeError("NotFound", "bot")
    if (!this.inGroup(botId, groupId)) throw new FakeError("Invalid", "This Bot isn't in the Group")
    const patch = given(raw)
    const { adminOff, ...owners } = patch
    if (Object.keys(owners).length > 0 && bot.ownerId !== this.db.meId)
      throw new FakeError("Forbidden", "Only the Bot's owner can change this")
    if (adminOff !== undefined && !this.managesBots(groupId))
      throw new FakeError("Forbidden", "You need the ManageBots permission to do this")
    const between = (n: number | undefined, min: number, max: number) =>
      n === undefined || (Number.isInteger(n) && n >= min && n <= max)
    if (!between(patch.minMessages, 10, 500) || !between(patch.perDay, 1, 48))
      throw new FakeError("Invalid", "Start after 10 to 500 messages, at most 48 times a day")
    const before = this.choice(botId, groupId)
    const next: GroupChoice = { ...before, ...patch }
    if (patch.enabled && next.adminOff) throw new FakeError("Forbidden", "An admin turned summaries off in this Group")
    // One Bot reads per Group, whether the owner turns it on or an admin allows it again.
    if (next.enabled && !next.adminOff) {
      const reader = this.groupReader(groupId)
      if (reader && reader.id !== botId)
        throw new FakeError(
          "Conflict",
          `${reader.displayName} already reads this Group. Its owner or an admin has to turn it off first.`,
        )
    }
    this.groups.set(`${botId} ${groupId}`, next)
    if (before.enabled && (next.adminOff || !next.enabled)) this.forgetReadings(groupId, botId)
    this.changed("group-settings")
    return this.setting(botId, groupId)
  }

  mine(groupId: string): MySummaries | null {
    this.requireOn()
    this.db.groupInfo(groupId)
    const bot = this.groupReader(groupId)
    return (
      bot && {
        groupId: id(groupId),
        botId: bot.id,
        botName: bot.displayName,
        ownerName: this.db.people.get(bot.ownerId)?.displayName ?? "",
        followUps: this.choice(bot.id, groupId).followUps,
        ...this.my(groupId),
      }
    )
  }

  setMine(groupId: string, raw: Patch<MyChoice>): MySummaries {
    if (!this.mine(groupId)) throw new FakeError("Invalid", "No Bot reads this Group")
    const patch = given(raw)
    this.personal.set(groupId, { ...this.my(groupId), ...patch })
    if (patch.nowLine !== undefined) this.emitLines(this.readIn(groupId))
    if (patch.topics === false)
      for (const p of this.privates)
        if (p.content._tag === "topics" && this.db.conversations.get(p.conversationId)?.groupId === groupId)
          this.remove(p)
    this.changed("group-settings")
    if (patch.dailyStory !== undefined) this.changed("daily-story")
    return this.mine(groupId)!
  }

  // ---- my own Bot reads for me ------------------------------------------------------------------------------------

  private myDms() {
    return this.db.homeRows().filter((r) => r.type === "conversation" && r.conversation.kind === "chat")
  }

  private folder(folderId: string): Folder | undefined {
    return this.db.folders.folders.find((f) => f.id === folderId)
  }

  /** What is in a folder, whether or not it hides read or muted chats. */
  private folderRows(folderId: string) {
    const f = this.folder(folderId)
    if (!f) return []
    const ctx = { now: this.db.now(), contacts: new Set(this.db.contacts.keys()) }
    return this.db.homeRows().filter((r) => inFolder(r, { ...f, excludeRead: false, excludeMuted: false }, ctx))
  }

  private takesDm(t: ReadTarget, conversationId: string) {
    return (
      t._tag === "all-dms" ||
      (t._tag === "dm" && t.conversationId === conversationId) ||
      (t._tag === "folder" &&
        this.folderRows(t.folderId).some((r) => r.type === "conversation" && r.conversation.id === conversationId))
    )
  }

  private readsDm(rule: ReadsForMe, conversationId: string) {
    return (
      rule.botId !== null &&
      rule.reads.some((t) => this.takesDm(t, conversationId)) &&
      !rule.never.some((t) => this.takesDm(t, conversationId))
    )
  }

  /** The topics of a channel a target takes ("" stands for posts without one). */
  private takesTopics(t: ReadTarget, channelId: string): ReadonlyArray<string> {
    const all = ["", ...this.db.channels.get(channelId).topics.map((x) => x.id)]
    if (t._tag === "all-channels") return all
    if (t._tag === "channel") return t.channelId === channelId ? (t.topicIds ?? all) : []
    if (t._tag !== "folder") return []
    const f = this.folder(t.folderId)
    if (f?.types.channels) return all
    const one = f?.channels.find((c) => c.channelId === channelId)
    return one ? (one.topicIds ?? all) : []
  }

  private readsChannel(rule: ReadsForMe, channelId: string) {
    const never = new Set(rule.never.flatMap((t) => this.takesTopics(t, channelId)))
    return rule.botId !== null && rule.reads.some((t) => this.takesTopics(t, channelId).some((x) => !never.has(x)))
  }

  readsForMe(): ReadsForMeState {
    this.requireForMe()
    const folders = this.reads.reads.flatMap((t) => (t._tag === "folder" ? this.folderRows(t.folderId) : []))
    return {
      ...this.reads,
      dms: this.myDms().filter((r) => r.type === "conversation" && this.readsDm(this.reads, r.conversation.id)).length,
      channels: this.db.serverRules.channels
        ? this.db.channels.listMine().filter((c) => this.readsChannel(this.reads, c.channel.id)).length
        : 0,
      groupsSkipped: new Set(folders.flatMap((r) => (r.type === "group" ? [r.group.id] : []))).size,
    }
  }

  private requireTarget(t: ReadTarget) {
    const fail = (what: string) => {
      throw new FakeError("Invalid", what)
    }
    if (t._tag === "folder" && !this.folder(t.folderId)) fail("Unknown folder")
    const isDm = (c: string) => this.myDms().some((r) => r.type === "conversation" && r.conversation.id === c)
    if (t._tag === "dm" && !isDm(t.conversationId))
      fail("Your Bot can read only your own Chats, never a Group or a Bot Chat")
    if (t._tag === "channel") {
      if (!this.db.channels.channels.has(t.channelId) || !this.db.channels.mine(t.channelId))
        fail("You don't follow that channel")
      const topics = this.db.channels.get(t.channelId).topics
      if (t.topicIds?.some((x) => !topics.some((y) => y.id === x))) fail("Unknown topic")
    }
  }

  setReadsForMe({ botId, reads, never }: ReadsForMe): ReadsForMeState {
    this.requireForMe()
    if (botId !== null && this.db.ownBot(botId).kind === "group")
      throw new FakeError("Invalid", "A Bot for one Group can't read for you")
    if (reads.length > 200 || never.length > 200) throw new FakeError("Invalid", "At most 200 on each list")
    for (const t of [...reads, ...never]) this.requireTarget(t)
    this.reads = { botId, reads, never }
    // A chat I took out loses what was read from it.
    for (const c of [...this.readings.keys()])
      if (this.db.conversations.get(c)?.kind === "chat" && !this.readsDm(this.reads, c)) this.forgetReading(c)
    this.changed("reads-for-me")
    return this.readsForMe()
  }

  readers(conversationId: string): Array<PrivateMessage["ownerId"]> {
    this.requireOn()
    const c = this.requireConversation(conversationId)
    if (c.kind !== "chat" || this.db.serverRules.summaries !== "on") return []
    return (this.otherReaders.get(conversationId) ?? []).map((p) => id(p))
  }

  // ---- quiet until ------------------------------------------------------------------------------------------------

  private requireChat(chat: ChatRef) {
    const seen = this.db.homeRows().some((r) => chatRefKey(homeRowRef(r)) === chatRefKey(chat))
    if (!seen) throw new FakeError("NotFound", "chat")
  }

  muteExceptions(chat: ChatRef): MuteExceptions {
    this.requireOn()
    this.requireChat(chat)
    return this.exceptions.get(chatRefKey(chat)) ?? { chat, mentions: false, aboutMe: false, words: "" }
  }

  setMuteExceptions(e: MuteExceptions): MuteExceptions {
    this.requireOn()
    this.requireChat(e.chat)
    if (e.words.length > MAX_EXCEPTION_LENGTH)
      throw new FakeError("Invalid", `At most ${MAX_EXCEPTION_LENGTH} characters`)
    const next = { ...e, words: e.words.trim() }
    this.exceptions.set(chatRefKey(e.chat), next)
    this.changed("mute-exceptions")
    return next
  }

  // ---- the daily story --------------------------------------------------------------------------------------------

  private slot(): DailyStory["slot"] {
    return new Date(this.db.now()).getHours() < 15 ? "morning" : "evening"
  }

  private slotKey() {
    return `${new Date(this.db.now()).toDateString()} ${this.slot()}`
  }

  dailyStory(): DailyStory | null {
    this.requireOn()
    const slot = this.slot()
    if (this.daySettings[slot] === null) return null
    const items = this.myReadings()
      .filter(([c]) => {
        const groupId = this.db.conversations.get(c)?.groupId
        return !groupId || this.my(groupId).dailyStory
      })
      .flatMap(([, r]) => r.items.map((i) => this.item(i)))
    const waits = (i: ReadingItem) => i.mine && (i.kind === "needs" || i.kind === "promise")
    const pages = [
      { kind: "waiting" as const, items: items.filter(waits) },
      { kind: "today" as const, items: items.filter((i) => i.kind === "coming" || i.kind === "decided") },
      { kind: "done" as const, items: items.filter((i) => i.kind === "done") },
    ].filter((p) => p.items.length > 0)
    if (pages.length === 0) return null
    return { slot, pages, createdAt: this.db.now(), viewed: this.dayViewed === this.slotKey() }
  }

  viewDailyStory() {
    this.requireOn()
    this.dayViewed = this.slotKey()
    this.changed("daily-story")
  }

  dailyStorySettings(): DailyStorySettings {
    this.requireOn()
    return this.daySettings
  }

  setDailyStorySettings(s: DailyStorySettings): DailyStorySettings {
    this.requireOn()
    try {
      new Intl.DateTimeFormat("en", { timeZone: s.timeZone })
    } catch {
      throw new FakeError("Invalid", "Unknown time zone")
    }
    this.daySettings = s
    this.changed("daily-story")
    return s
  }

  // ---- channel stories --------------------------------------------------------------------------------------------

  botChannelPlaces(botId: string): Array<BotChannelPlace> {
    this.requireOn()
    this.db.ownBot(botId)
    return [...this.db.channels.channels.values()]
      .filter((c) => this.db.channels.members.get(c.id)?.get(botId)?.role === "admin")
      .map((c) => ({
        mode: null,
        memberMode: null,
        instructions: "",
        writePosts: false,
        publishStories: false,
        askFirst: null,
        ...this.channelPlaces.get(`${botId} ${c.id}`),
        botId: id(botId),
        channelId: c.id,
        channelName: c.name,
      }))
  }

  setBotChannelPlace(botId: string, channelId: string, raw: ChannelPatch): BotChannelPlace {
    const place = this.botChannelPlaces(botId).find((p) => p.channelId === channelId)
    if (!place) throw new FakeError("Invalid", "This Bot isn't an admin of the channel")
    const patch = given(raw)
    if ((patch.instructions?.length ?? 0) > 4000) throw new FakeError("Invalid", "At most 4000 characters")
    const { botId: _b, channelId: _c, channelName: _n, ...next } = { ...place, ...patch }
    this.channelPlaces.set(`${botId} ${channelId}`, next)
    return { ...place, ...next }
  }

  channelStories(): Array<ChannelStory> {
    this.requireOn()
    if (!this.db.serverRules.channels || !this.db.serverRules.stories) return []
    return this.stories.flatMap((s) => {
      const me = this.db.channels.mine(s.channelId)
      if (!me || s.expiresAt <= this.db.now()) return []
      const pages = s.pages.filter((p) => {
        const post = this.db.find(p.postId)
        return post !== null && post.deletedAt === null && followsTopic(me.topics, post)
      })
      return pages.length > 0 ? [{ ...s, pages, canDelete: this.db.channels.amAdmin(s.channelId) }] : []
    })
  }

  private story(storyId: string) {
    const s = this.channelStories().find((x) => x.id === storyId)
    if (!s) throw new FakeError("NotFound", "story")
    return s
  }

  viewChannelStory(storyId: string) {
    this.story(storyId)
    this.stories = this.stories.map((s) => (s.id === storyId ? { ...s, viewed: true } : s))
    this.changed("channel-stories")
  }

  deleteChannelStory(storyId: string) {
    if (!this.story(storyId).canDelete) throw new FakeError("Forbidden", "Only the channel's admins can do this")
    this.stories = this.stories.filter((s) => s.id !== storyId)
    this.changed("channel-stories")
  }

  // ---- seed -------------------------------------------------------------------------------------------------------

  /** Records a reading of everything in the conversation so far. `from`: the start of the message an item comes from. */
  read(
    conversationId: string,
    botId: string,
    now: Reading["now"],
    items: ReadonlyArray<{
      readonly kind: ReadingItemKind
      readonly title: string
      readonly text: string
      readonly mine?: boolean
      readonly due?: number
      readonly from: string
    }>,
  ) {
    const flow = this.flow(conversationId)
    this.readings.set(conversationId, {
      botId,
      now,
      throughSeq: flow.at(-1)?.seq ?? 0,
      items: items.flatMap(({ from, mine = false, due = null, ...i }) => {
        const source = this.db.messages.get(conversationId)?.find((m) => m.body.startsWith(from))
        return source
          ? [
              {
                ...i,
                id: id<ReadingItem["id"]>(this.db.nextId("ri")),
                conversationId: id<ReadingItem["conversationId"]>(conversationId),
                mine,
                due,
                messageId: source.id,
                seq: source.seq,
                threadRootId: source.threadRootId,
                createdAt: this.db.now(),
              },
            ]
          : []
      }),
    })
    this.emitLines([conversationId])
  }

  private seedProduct(t0: number) {
    const product = seedProductTeam(this.db, t0)
    this.inside.add("g_product")
    this.groups.set("b_team g_product", { ...GROUP_DEFAULT, enabled: true })
    const demo = new Date(t0)
    demo.setHours(16, 0, 0, 0)
    this.read(product, "b_team", { text: "Login fix waits for your review", needsMe: true, due: null }, [
      { kind: "needs", title: "Login fix", text: "Fixed, waits for your review", mine: true, from: "Pushed a fix" },
      { kind: "decided", title: "Free tier", text: "Stays at 3 Bots", from: "Free tier:" },
      { kind: "coming", title: "Acme demo", text: "Omar presents", due: demo.getTime(), from: "Acme demo moved" },
    ])
  }

  /** "Product team", read by Omar's Team Bot; my Atlas reads Nawah Team and my DMs; a story from my channel. */
  seed() {
    const db = this.db
    for (const m of db.members) if (m.memberId === db.meId) this.inside.add(m.groupId)
    const t0 = db.now()
    const at = (ago: number) => t0 - ago
    // A workspace may have only its main Group.
    if (db.serverRules.mode !== "workspace" || db.serverRules.createGroups !== "off") this.seedProduct(t0)

    const general = [...db.rooms.values()].find((r) => r.groupId === "g_team" && r.name === "general")!.conversationId
    this.groups.set("b_atlas g_team", { ...GROUP_DEFAULT, enabled: true, minMessages: 10 })
    this.read(general, "b_atlas", { text: "Release notes wait for you", needsMe: true, due: null }, [
      { kind: "needs", title: "Release notes", text: "Hussein wants a look", mine: true, from: "@ali can you look" },
      { kind: "coming", title: "Lunch", text: "At 1", from: "Lunch at 1?" },
    ])

    const dm = (personId: string) =>
      [...db.conversations.values()].find((c) => c.kind === "chat" && db.participants.get(c.id)?.has(personId))?.id
    const [omar, mama, hussein] = [dm("p_omar"), dm("p_mama"), dm("p_hussein")]
    this.reads = {
      botId: id("b_atlas"),
      reads: [{ _tag: "all-dms" }],
      never: mama ? [{ _tag: "dm", conversationId: mama }] : [],
    }
    if (omar)
      this.read(omar, "b_atlas", { text: "Omar starts the new job on Sunday", needsMe: false, due: null }, [
        { kind: "coming", title: "New job", text: "Omar starts on Sunday", from: "Thanks! Starting" },
      ])
    if (hussein) this.otherReaders.set(hussein, ["p_hussein"])

    const dev = db.channels.channels.get("ch_dev")
    if (dev) {
      db.channels.setMember(dev.id, "b_atlas", "admin", at(10 * DAY))
      const pages = [
        ["Version 0.3 is out", "Room kinds, folders, and a first look at channels.", "**v0.3 is out.**"],
        ["Edit with one key", "Press ↑ in an empty composer to edit your last message.", "Press ↑"],
      ] as const
      this.stories = [
        {
          id: id("cs_dev"),
          channelId: dev.id,
          channelName: dev.name,
          botName: "Atlas",
          pages: pages.flatMap(([title, text, from]) => {
            const post = db.channels.posts(dev.id).find((p) => p.body.startsWith(from))
            return post ? [{ title, text, postId: post.id }] : []
          }),
          createdAt: at(2 * HOUR),
          expiresAt: at(-22 * HOUR),
          viewed: false,
          canDelete: false,
        },
      ]
      this.channelPlaces.set(`b_atlas ${dev.id}`, {
        mode: null,
        memberMode: null,
        instructions: "Every evening, turn today's posts into a story. Lead with what changed for users.",
        writePosts: true,
        publishStories: true,
        askFirst: null,
      })
    }
  }
}

/** Omar's Group with a busy morning: 3 messages I read, then 47 I didn't. Answers its room's conversation. */
const seedProductTeam = (db: FakeDb, t0: number): string => {
  const groupId = "g_product"
  db.groups.set(groupId, {
    id: id(groupId),
    name: "Product team",
    ownerId: id("p_omar"),
    photoUpdatedAt: null,
    createdAt: t0 - 40 * DAY,
  })
  const bot: Bot = {
    ...db.bots.get("b_reviewer")!,
    id: id("b_team"),
    ownerId: id("p_omar"),
    handle: "teambot",
    displayName: "Team Bot",
    connectorId: id("k_omar"),
    chatAccess: "owner",
    runsOn: "owner",
    soul: "",
    instructions: "",
    createdAt: t0 - 20 * DAY,
  }
  db.bots.set(bot.id, bot)
  db.botStatus.set(bot.id, { botId: bot.id, state: "idle", detail: null })
  for (const m of ["p_omar", "p_ali", "p_hassan", "p_hussein", "p_zahraa", bot.id])
    db.members.push({
      groupId: id(groupId),
      memberId: id(m),
      role: m === "p_omar" ? "owner" : "member",
      joinedAt: t0 - 40 * DAY,
      roleIds: [],
    })
  const conversationId = db.addRoom(groupId, "general", null, null).conversationId
  const last = PRODUCT_TALK.length - 1
  PRODUCT_TALK.forEach(([who, body], i) => {
    // From three hours ago to twelve minutes ago.
    const createdAt = t0 - 12 * MIN - Math.round(((last - i) / last) * 168) * MIN
    db.insertMessage({ conversationId, authorId: `p_${who}`, body, createdAt })
  })
  db.participants.get(conversationId)!.set(db.meId, READ_BEFORE)
  return conversationId
}

const READ_BEFORE = 3
const PRODUCT_TALK: ReadonlyArray<readonly ["omar" | "hassan" | "hussein" | "zahraa" | "ali", string]> = [
  ["omar", "Morning. Three things today: login, pricing, the Acme demo."],
  ["ali", "I'm in from 11"],
  ["hassan", "Morning all"],
  // ---- what I haven't read ----
  ["hussein", "Two people wrote to support: they get signed out on Android"],
  ["zahraa", "Since when?"],
  ["hussein", "Since last night's build"],
  ["zahraa", "I can reproduce it. Looking now"],
  ["hassan", "Same here on a Pixel"],
  ["hussein", "iPhone is fine"],
  ["zahraa", "The sign-in token isn't renewed after an hour"],
  ["omar", "How long to fix?"],
  ["zahraa", "Half an hour, I think"],
  ["omar", "Good. While we wait: pricing"],
  ["hussein", "Do we raise the free tier to 5 Bots?"],
  ["hassan", "Most people use one or two"],
  ["hussein", "The ones who ask for more ask for ten"],
  ["omar", "Then 5 changes nothing for them"],
  ["hassan", "True"],
  ["hussein", "What do others do?"],
  ["hassan", "Three is common"],
  ["zahraa", "Pushed a fix for the login problem. Ali, can you review it before 2?"],
  ["hassan", "Tested on web, works"],
  ["hussein", "I'll answer the two support tickets"],
  ["omar", "Thanks. Tell them it's out today"],
  ["hussein", "Done"],
  ["omar", "Back to pricing. Any reason not to keep it as it is?"],
  ["hussein", "None from me"],
  ["hassan", "None"],
  ["omar", "Free tier: we keep 3 Bots. Final."],
  ["hassan", "👍"],
  ["hussein", "I'll update the page"],
  ["zahraa", "The pricing page still says 2 in one place"],
  ["hussein", "Good catch, fixing both"],
  ["omar", "Now the demo. Who has the slides?"],
  ["hassan", "Me. Twelve of them"],
  ["omar", "Can we do eight?"],
  ["hassan", "Cutting"],
  ["zahraa", "Show the Android app too, once the fix is in"],
  ["omar", "Only if it's reviewed"],
  ["hussein", "The demo account is ready"],
  ["hassan", "Eight slides now. Link is in the calendar"],
  ["omar", "Looks good"],
  ["hussein", "Acme asked if we can start later"],
  ["omar", "How much later?"],
  ["hussein", "They said any time after 3"],
  ["zahraa", "Works for me"],
  ["hassan", "Same"],
  ["omar", "I'll call them"],
  ["hussein", "They picked up fast"],
  ["omar", "Acme demo moved to 4 pm, I will present"],
]
