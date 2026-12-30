// The fake server's channels and Feed: the same rules as `channels.*` and `feed.*` on the server (see channel.ts and
// the RPC docs in rpc.ts). One viewer (me), so masking and unread counts are computed for `db.meId`.
import {
  type Channel,
  type ChannelLink,
  type ChannelMembership,
  type ChannelPreview,
  type ChannelRole,
  type ChannelRow,
  type ChannelShowIn,
  type ChannelSubscriber,
  type ChannelTopic,
  type ChannelVisibility,
  type Conversation,
  DEFAULT_FEED_PREFS,
  type FeedCursor,
  type FeedPrefs,
  isChannelAdmin,
  MAX_CHANNEL_TOPICS,
  type Message,
  type Photo,
  type SavedCursor,
  type SavedPost,
  showsInFeed,
} from "@nawah/contracts"
import type { FakeDb } from "./db.ts"
import { FakeError } from "./db.ts"

const id = <T>(s: string | null) => s as T

interface Member {
  role: ChannelRole
  showIn: ChannelShowIn
  topics: ReadonlyArray<string> | null
  mutedUntil: number | null
  joinedAt: number
}

interface Link {
  channelId: string
  groupId: string
  sectionId: string | null
  position: number
  topicIds: ReadonlyArray<string> | null
}

/** A channel's post: a root message of its conversation that the channel sent. */
export const isPost = (m: Message) => m.channelId !== null && m.threadRootId === null && m.deletedAt === null

/** The post's topic: the single entry of its tags. */
export const topicOf = (m: Pick<Message, "tags">): string | null => m.tags[0] ?? null

/** I follow the post's topic (null follows every topic; a post without a topic is for everyone). */
export const followsTopic = (topics: ReadonlyArray<string> | null, m: Pick<Message, "tags">) => {
  const t = topicOf(m)
  return topics === null || t === null || topics.includes(t)
}

export class FakeChannels {
  readonly channels = new Map<string, Channel>()
  /** channelId → memberId → membership. */
  readonly members = new Map<string, Map<string, Member>>()
  readonly links: Array<Link> = []
  /** channelId → its invite code. */
  readonly codes = new Map<string, string>()
  /** Post id → views from other readers (the fake's crowd). Mine adds one once my read mark passes it. */
  readonly views = new Map<string, number>()
  private readonly seen = new Set<string>()
  /** Post id → when I saved it. */
  private readonly saved = new Map<string, number>()
  prefs: FeedPrefs = DEFAULT_FEED_PREFS

  constructor(private readonly db: FakeDb) {}

  // ---- reading ------------------------------------------------------------------------------------------

  get(channelId: string): Channel {
    const ch = this.channels.get(channelId)
    if (!ch) throw new FakeError("NotFound", "channel")
    return ch
  }

  byConversation(conversationId: string): Channel | null {
    for (const ch of this.channels.values()) if (ch.conversationId === conversationId) return ch
    return null
  }

  mine(channelId: string): Member | null {
    return this.members.get(channelId)?.get(this.db.meId) ?? null
  }

  amAdmin(channelId: string) {
    return isChannelAdmin(this.mine(channelId)?.role)
  }

  private inGroup(groupId: string) {
    return this.db.members.some((m) => m.groupId === groupId && m.memberId === this.db.meId)
  }

  /** The Groups of mine this channel is linked into. */
  private myLinks(channelId: string) {
    return this.links.filter((l) => l.channelId === channelId && this.inGroup(l.groupId))
  }

  /** I can read it: subscribed, public, or linked into a Group of mine. */
  canRead(channelId: string) {
    const ch = this.channels.get(channelId)
    if (!ch) return false
    return this.mine(channelId) !== null || ch.visibility === "public" || this.myLinks(channelId).length > 0
  }

  /** I can comment: comments on, and subscribed or in a linked Group. */
  canComment(channelId: string) {
    return this.get(channelId).comments && (this.mine(channelId) !== null || this.myLinks(channelId).length > 0)
  }

  private readable(channelId: string) {
    if (!this.canRead(channelId)) throw new FakeError("NotFound", "channel")
    return this.get(channelId)
  }

  private requireAdmin(channelId: string) {
    const ch = this.readable(channelId)
    if (!this.amAdmin(channelId)) throw new FakeError("Forbidden", "Only the channel's admins can do this")
    return ch
  }

  private requireOwner(channelId: string) {
    const ch = this.readable(channelId)
    if (this.mine(channelId)?.role !== "owner") throw new FakeError("Forbidden", "Only the channel's owner can do this")
    return ch
  }

  /** The channel's posts, oldest first. */
  posts(channelId: string): Array<Message> {
    const ch = this.get(channelId)
    return (this.db.messages.get(ch.conversationId) ?? []).filter(isPost)
  }

  readSeq(ch: Channel) {
    return this.db.participants.get(ch.conversationId)?.get(this.db.meId) ?? 0
  }

  /** The post as I read it: unsigned posts show the channel as author to everyone but its admins; views counted. */
  mask(m: Message): Message {
    if (m.channelId === null) return m
    const ch = this.channels.get(m.channelId)
    const views = (this.views.get(m.id) ?? 0) + (this.seen.has(m.id) ? 1 : 0)
    const masked = m.signature === null && !this.amAdmin(m.channelId) ? { authorId: id<never>(m.channelId) } : {}
    return { ...m, ...masked, views: ch && m.threadRootId === null ? views : m.views }
  }

  membership(channelId: string): ChannelMembership | null {
    const m = this.mine(channelId)
    return m && { role: m.role, showIn: m.showIn, topics: m.topics, mutedUntil: m.mutedUntil, joinedAt: m.joinedAt }
  }

  row(channelId: string): ChannelRow {
    const channel = this.get(channelId)
    const m = this.mine(channelId)
    const topics = m?.topics ?? null
    const followed = this.posts(channelId).filter((p) => followsTopic(topics, p))
    const lastRead = this.readSeq(channel)
    const last = followed.at(-1)
    return {
      channel,
      membership: this.membership(channelId),
      lastPost: last ? this.db.read(last) : null,
      unreadPosts: m ? followed.filter((p) => p.seq > lastRead && p.authorId !== this.db.meId).length : 0,
      lastReadSeq: lastRead,
    }
  }

  /** Tell my sessions the row changed, or that it is gone for me. */
  changed(channelId: string) {
    if (this.channels.has(channelId) && (this.mine(channelId) || this.canRead(channelId)))
      this.db.emit({ _tag: "ChannelUpserted", row: this.row(channelId) })
    else this.db.emit({ _tag: "ChannelRemoved", channelId: id(channelId) })
  }

  listMine(): Array<ChannelRow> {
    return [...this.channels.keys()].filter((c) => this.mine(c)).map((c) => this.row(c))
  }

  getRow(channelId: string): ChannelRow {
    this.readable(channelId)
    return this.row(channelId)
  }

  private preview(ch: Channel): ChannelPreview {
    return {
      channel: ch,
      posts:
        ch.visibility === "public"
          ? this.posts(ch.id)
              .slice(-20)
              .reverse()
              .map((p) => this.db.read(p))
          : [],
    }
  }

  resolve(handle: string): ChannelPreview {
    const ch = [...this.channels.values()].find((c) => c.handle === handle && c.visibility === "public")
    if (!ch) throw new FakeError("NotFound", "channel")
    return this.preview(ch)
  }

  previewInvite(code: string): ChannelPreview {
    const channelId = [...this.codes].find(([, c]) => c === code)?.[0]
    if (!channelId) throw new FakeError("NotFound", "invite")
    return this.preview(this.get(channelId))
  }

  // ---- channel settings --------------------------------------------------------------------------------

  private handleTaken(handle: string, except: string | null) {
    return (
      [...this.db.people.values()].some((p) => p.handle === handle) ||
      [...this.db.bots.values()].some((b) => b.handle === handle) ||
      [...this.channels.values()].some((c) => c.handle === handle && c.id !== except)
    )
  }

  private checkHandle(visibility: ChannelVisibility, handle: string | null, except: string | null) {
    if (visibility === "public" && handle === null) throw new FakeError("Invalid", "A public channel needs a handle")
    if (handle !== null && this.handleTaken(handle, except)) throw new FakeError("Conflict", `@${handle} is taken`)
  }

  create(input: { name: string; handle: string | null; about: string | null; visibility: ChannelVisibility }) {
    const handle = input.visibility === "public" ? input.handle : null
    this.checkHandle(input.visibility, handle, null)
    if (input.visibility === "public") this.db.filter.check(input.name, handle, input.about)
    const ch = this.add({ ...input, handle, ownerId: this.db.meId })
    this.members.get(ch.id)!.get(this.db.meId)!.showIn = this.prefs.defaultShowIn
    this.changed(ch.id)
    return this.row(ch.id)
  }

  /** A new channel owned by `ownerId` (the seed's too). */
  add(input: {
    name: string
    handle: string | null
    about: string | null
    visibility: ChannelVisibility
    ownerId: string
    createdAt?: number
    signPosts?: boolean
    comments?: boolean
    topics?: ReadonlyArray<ChannelTopic>
    subscribers?: number
    key?: string
  }): Channel {
    const channelId = input.key ? `ch_${input.key}` : this.db.nextId("ch")
    const createdAt = input.createdAt ?? this.db.now()
    const conv = this.db.addConversation("channel", { createdAt, channelId })
    const ch: Channel = {
      id: id(channelId),
      conversationId: conv.id,
      name: input.name,
      handle: input.handle,
      about: input.about,
      photoUpdatedAt: null,
      visibility: input.visibility,
      signPosts: input.signPosts ?? false,
      comments: input.comments ?? true,
      topics: input.topics ?? [],
      subscriberCount: input.subscribers ?? 1,
      createdAt,
    }
    this.channels.set(ch.id, ch)
    this.members.set(ch.id, new Map())
    this.setMember(ch.id, input.ownerId, "owner", createdAt)
    return ch
  }

  /** `n` older posts, all read. */
  crowd(channelId: string, n: number) {
    const ch = this.get(channelId)
    const list = this.db.messages.get(ch.conversationId)!
    const pattern = list.find(isPost)!
    const lines = [
      "A short note about naming things.",
      "Three small changes that made the build twice as fast, and one that made it slower. We kept the first three.",
      "Reading list for the weekend.",
      "Why the simplest index is often the right one. It is about what you leave out: every index is paid for on each write, and most of them are never read.",
    ]
    const old = Array.from({ length: n }, (_, i) => ({
      ...pattern,
      id: `${pattern.id}_${i}` as Message["id"],
      seq: i - n,
      body: `${n - i}. ${lines[i % lines.length]}`,
      createdAt: pattern.createdAt - (n - i) * 3_600_000,
      reactions: i % 4 === 0 ? pattern.reactions : [],
    }))
    list.unshift(...old)
  }

  setMember(channelId: string, memberId: string, role: ChannelRole, joinedAt = this.db.now()) {
    const ch = this.get(channelId)
    const list = this.members.get(channelId)!
    const known = list.get(memberId)
    list.set(memberId, known ? { ...known, role } : { role, showIn: "both", topics: null, mutedUntil: null, joinedAt })
    if (!this.db.participants.get(ch.conversationId)!.has(memberId))
      this.db.participants.get(ch.conversationId)!.set(memberId, 0)
  }

  private put(ch: Channel) {
    this.channels.set(ch.id, ch)
    this.changed(ch.id)
    // Linked Groups show its name, photo and topics.
    for (const l of this.links.filter((x) => x.channelId === ch.id)) this.emitGroup(l.groupId)
    return ch
  }

  update(input: {
    channelId: string
    name: string
    handle: string | null
    about: string | null
    visibility: ChannelVisibility
    signPosts: boolean
    comments: boolean
  }) {
    const ch = this.requireAdmin(input.channelId)
    const handle = input.visibility === "public" ? input.handle : null
    this.checkHandle(input.visibility, handle, ch.id)
    const old = ch.visibility === "public" ? [ch.name, ch.handle, ch.about] : []
    if (input.visibility === "public")
      this.db.filter.check(...[input.name, handle, input.about].filter((x) => !old.includes(x)))
    const { channelId: _, ...rest } = input
    return this.put({ ...ch, ...rest, handle })
  }

  setPhoto(channelId: string, photo: Photo | null) {
    const ch = this.requireAdmin(channelId)
    if (this.db.options.photoBucket === false) throw new FakeError("Invalid", "Photos need a bucket (S3_*)")
    if (photo) this.db.photos.set(channelId, photo)
    else this.db.photos.delete(channelId)
    return this.put({ ...ch, photoUpdatedAt: photo ? this.db.now() : null })
  }

  photo(channelId: string) {
    this.readable(channelId)
    const photo = this.db.photos.get(channelId)
    if (!photo) throw new FakeError("NotFound", "photo")
    return photo
  }

  delete(channelId: string) {
    this.requireOwner(channelId)
    this.close(channelId)
  }

  /** Gone for everyone, whoever asks: a report was decided. */
  close(channelId: string) {
    const ch = this.get(channelId)
    const groups = new Set(this.links.filter((l) => l.channelId === channelId).map((l) => l.groupId))
    for (let i = this.links.length - 1; i >= 0; i--) if (this.links[i]!.channelId === channelId) this.links.splice(i, 1)
    this.channels.delete(channelId)
    this.members.delete(channelId)
    this.codes.delete(channelId)
    this.db.messages.delete(ch.conversationId)
    this.db.conversations.delete(ch.conversationId)
    this.db.participants.delete(ch.conversationId)
    this.db.emit({ _tag: "ChannelRemoved", channelId: ch.id })
    for (const g of groups) this.emitGroup(g)
  }

  setTopics(channelId: string, topics: ReadonlyArray<ChannelTopic>) {
    const ch = this.requireAdmin(channelId)
    if (topics.length > MAX_CHANNEL_TOPICS) throw new FakeError("Invalid", `At most ${MAX_CHANNEL_TOPICS} topics`)
    const ids = topics.map((t) => t.id)
    if (new Set(ids).size !== ids.length) throw new FakeError("Invalid", "Topics need unique ids")
    const names = topics.map((t) => t.name.toLowerCase())
    if (new Set(names).size !== names.length) throw new FakeError("Conflict", "Two topics have the same name")
    // A removed topic leaves its posts without one.
    const list = this.db.messages.get(ch.conversationId) ?? []
    list.forEach((m, i) => {
      if (isPost(m) && topicOf(m) !== null && !ids.includes(topicOf(m)!)) {
        list[i] = { ...m, tags: [] }
        this.db.emit({ _tag: "MessageUpserted", message: list[i]! })
      }
    })
    // Followed topic lists forget removed ones.
    for (const m of this.members.get(channelId)!.values())
      if (m.topics !== null) m.topics = m.topics.filter((t) => ids.includes(t))
    return this.put({ ...ch, topics })
  }

  setPostTopic(messageId: string, topicId: string | null) {
    const m = this.db.find(messageId)
    if (!m || !isPost(m)) throw new FakeError("NotFound", "post")
    const ch = this.requireAdmin(m.channelId!)
    if (topicId !== null && !ch.topics.some((t) => t.id === topicId)) throw new FakeError("Invalid", "Unknown topic")
    const list = this.db.messages.get(m.conversationId)!
    const next = { ...m, tags: topicId === null ? [] : [topicId] }
    list[list.findIndex((x) => x.id === m.id)] = next
    this.db.emit({ _tag: "MessageUpserted", message: next })
    this.changed(ch.id)
    return this.db.read(next)
  }

  // ---- subscribing --------------------------------------------------------------------------------------

  join(input: {
    channelId: string | null
    code: string | null
    showIn: ChannelShowIn
    topics: ReadonlyArray<string> | null
  }) {
    let channelId = input.channelId
    if (input.code !== null) {
      channelId = [...this.codes].find(([, c]) => c === input.code)?.[0] ?? null
      if (!channelId) throw new FakeError("NotFound", "invite")
    } else if (channelId === null) throw new FakeError("Invalid", "A channel or an invite code")
    const ch = this.get(channelId)
    if (input.code === null && ch.visibility !== "public" && !this.mine(channelId))
      throw new FakeError("Forbidden", "This channel needs an invite link")
    const known = this.mine(channelId)
    const topics = this.cleanTopics(ch, input.topics)
    if (!known) {
      this.setMember(channelId, this.db.meId, "subscriber")
      // A new subscriber starts caught up.
      const last = (this.db.messages.get(ch.conversationId) ?? []).at(-1)?.seq ?? 0
      this.db.participants.get(ch.conversationId)!.set(this.db.meId, last)
      this.channels.set(ch.id, { ...ch, subscriberCount: ch.subscriberCount + 1 })
    }
    Object.assign(this.mine(channelId)!, { showIn: input.showIn, topics })
    this.changed(channelId)
    return this.row(channelId)
  }

  private cleanTopics(ch: Channel, topics: ReadonlyArray<string> | null) {
    if (topics === null) return null
    if (topics.some((t) => !ch.topics.some((x) => x.id === t))) throw new FakeError("Invalid", "Unknown topic")
    return [...new Set(topics)]
  }

  leave(channelId: string) {
    const ch = this.readable(channelId)
    const m = this.mine(channelId)
    if (!m) throw new FakeError("Invalid", "You are not subscribed")
    if (m.role === "owner") throw new FakeError("Invalid", "The owner can't leave. Delete the channel instead.")
    this.members.get(channelId)!.delete(this.db.meId)
    this.channels.set(ch.id, { ...ch, subscriberCount: Math.max(0, ch.subscriberCount - 1) })
    this.db.emit({ _tag: "ChannelRemoved", channelId: ch.id })
  }

  setMembership(channelId: string, showIn: ChannelShowIn, topics: ReadonlyArray<string> | null) {
    const ch = this.readable(channelId)
    const m = this.mine(channelId)
    if (!m) throw new FakeError("Invalid", "You are not subscribed")
    Object.assign(m, { showIn, topics: this.cleanTopics(ch, topics) })
    this.changed(channelId)
    return this.row(channelId)
  }

  mute(channelId: string, until: number | null) {
    this.readable(channelId)
    const m = this.mine(channelId)
    if (!m) throw new FakeError("Invalid", "You are not subscribed")
    m.mutedUntil = until
    this.changed(channelId)
  }

  inviteCode(channelId: string) {
    this.requireAdmin(channelId)
    const known = this.codes.get(channelId)
    if (known) return known
    return this.resetInvite(channelId)
  }

  resetInvite(channelId: string) {
    this.requireAdmin(channelId)
    const code = Math.random().toString(36).slice(2, 10)
    this.codes.set(channelId, code)
    return code
  }

  subscribers(channelId: string, before: number | null, limit: number): Array<ChannelSubscriber> {
    this.requireAdmin(channelId)
    const rank = (r: ChannelRole) => (r === "owner" ? 0 : r === "admin" ? 1 : 2)
    return [...this.members.get(channelId)!]
      .filter(([, m]) => before === null || m.joinedAt < before)
      .sort(([, a], [, b]) => rank(a.role) - rank(b.role) || b.joinedAt - a.joinedAt)
      .slice(0, limit)
      .map(([memberId, m]) => ({
        memberId: id(memberId),
        role: m.role,
        joinedAt: m.joinedAt,
        person: this.db.people.has(memberId) ? this.db.personWithStatus(memberId) : null,
        bot: this.db.bots.has(memberId)
          ? { bot: this.db.bots.get(memberId)!, status: this.db.botStatus.get(memberId)! }
          : null,
      }))
  }

  setRole(channelId: string, memberId: string, role: "admin" | "subscriber") {
    this.requireOwner(channelId)
    const m = this.members.get(channelId)!.get(memberId)
    if (!m) throw new FakeError("NotFound", "subscriber")
    if (m.role === "owner") throw new FakeError("Invalid", "The owner stays the owner")
    m.role = role
    this.changed(channelId)
  }

  transferOwnership(channelId: string, personId: string) {
    this.requireOwner(channelId)
    if (personId === this.db.meId) throw new FakeError("Invalid", "You already own this Channel")
    const next = this.members.get(channelId)!.get(personId)
    if (!next || !personId.startsWith("p_")) throw new FakeError("NotFound", "subscriber")
    this.mine(channelId)!.role = "subscriber"
    next.role = "owner"
    this.changed(channelId)
    return this.row(channelId)
  }

  addBot(channelId: string, botId: string) {
    this.requireOwner(channelId)
    const bot = this.db.bots.get(botId)
    if (!bot || bot.ownerId !== this.db.meId) throw new FakeError("Forbidden", "Only your own Bots")
    this.db.kinds.requireEverywhere(bot, "channel")
    this.setMember(channelId, botId, "admin")
    const ch = this.get(channelId)
    this.channels.set(ch.id, { ...ch, subscriberCount: ch.subscriberCount + 1 })
    this.changed(channelId)
  }

  /** The Bot goes from the channel, its rights checked by the caller. */
  dropBot(channelId: string, botId: string) {
    const ch = this.get(channelId)
    this.members.get(channelId)!.delete(botId)
    this.db.participants.get(ch.conversationId)?.delete(botId)
    this.channels.set(ch.id, { ...ch, subscriberCount: Math.max(0, ch.subscriberCount - 1) })
    this.changed(channelId)
  }

  remove(channelId: string, memberId: string) {
    const ch = this.requireAdmin(channelId)
    const list = this.members.get(channelId)!
    const m = list.get(memberId)
    if (!m) throw new FakeError("NotFound", "subscriber")
    if (m.role === "owner") throw new FakeError("Forbidden", "The owner can't be removed")
    if (m.role === "admin" && this.mine(channelId)?.role !== "owner")
      throw new FakeError("Forbidden", "Only the owner removes admins")
    list.delete(memberId)
    this.channels.set(ch.id, { ...ch, subscriberCount: Math.max(0, ch.subscriberCount - 1) })
    this.changed(channelId)
  }

  // ---- Group links --------------------------------------------------------------------------------------

  private canManageRooms(groupId: string) {
    if (!this.inGroup(groupId)) return false
    return this.db.roleBook.groupPermissions(groupId, this.db.meId).includes("ManageRooms")
  }

  linksOf(groupId: string): Array<ChannelLink> {
    return this.links
      .filter((l) => l.groupId === groupId && this.channels.has(l.channelId))
      .sort((a, b) => a.position - b.position)
      .map((l) => ({
        channelId: id(l.channelId),
        groupId: id(l.groupId),
        sectionId: id(l.sectionId),
        position: l.position,
        topicIds: l.topicIds,
        channel: this.get(l.channelId),
      }))
  }

  private emitGroup(groupId: string) {
    if (this.db.groups.has(groupId) && this.inGroup(groupId)) this.db.emitGroup(groupId)
  }

  link(input: {
    channelId: string
    groupId: string
    sectionId: string | null
    topicIds: ReadonlyArray<string> | null
  }) {
    const ch = this.readable(input.channelId)
    if (!this.db.groups.has(input.groupId)) throw new FakeError("NotFound", "group")
    if (!this.canManageRooms(input.groupId)) throw new FakeError("Forbidden", "You can't manage rooms in this Group")
    if (ch.visibility === "private" && !this.amAdmin(ch.id))
      throw new FakeError("Forbidden", "Only the channel's admins can link a private channel")
    if (input.sectionId !== null && this.db.sections.get(input.sectionId)?.groupId !== input.groupId)
      throw new FakeError("Invalid", "That section is in another Group")
    const topicIds = this.cleanTopics(ch, input.topicIds)
    const known = this.links.find((l) => l.channelId === ch.id && l.groupId === input.groupId)
    if (known) Object.assign(known, { sectionId: input.sectionId, topicIds })
    else {
      const position = [...this.db.rooms.values()].filter((r) => r.groupId === input.groupId).length + this.links.length
      this.links.push({ channelId: ch.id, groupId: input.groupId, sectionId: input.sectionId, position, topicIds })
    }
    this.emitGroup(input.groupId)
    return this.linksOf(input.groupId).find((l) => l.channelId === ch.id)!
  }

  unlink(channelId: string, groupId: string) {
    const at = this.links.findIndex((l) => l.channelId === channelId && l.groupId === groupId)
    if (at < 0) throw new FakeError("NotFound", "link")
    if (!this.canManageRooms(groupId) && !this.amAdmin(channelId))
      throw new FakeError("Forbidden", "You can't unlink this channel")
    this.links.splice(at, 1)
    this.emitGroup(groupId)
  }

  groupLinks(channelId: string) {
    this.requireAdmin(channelId)
    return this.links
      .filter((l) => l.channelId === channelId && this.db.groups.has(l.groupId))
      .map((l) => ({
        groupId: id<never>(l.groupId),
        groupName: this.db.groups.get(l.groupId)!.name,
        topicIds: l.topicIds,
      }))
  }

  // ---- posting and reading ------------------------------------------------------------------------------

  /** May I send this here: admins post, commenters comment on posts. */
  checkSend(ch: Channel, threadRootId: string | null, topicId: string | null | undefined) {
    if (threadRootId === null) {
      if (!this.amAdmin(ch.id)) throw new FakeError("Forbidden", "Only the channel's admins post")
      if (topicId != null && !ch.topics.some((t) => t.id === topicId)) throw new FakeError("Invalid", "Unknown topic")
      return
    }
    if (topicId != null) throw new FakeError("Invalid", "Only a post has a topic")
    const root = this.db.find(threadRootId)
    if (!root || !isPost(root)) throw new FakeError("NotFound", "post")
    if (!ch.comments) throw new FakeError("Forbidden", "Comments are off in this channel")
    if (!this.canComment(ch.id)) throw new FakeError("Forbidden", "Join the channel to comment")
  }

  /** A new post: the channel's, with its topic and, when the channel signs posts, my name. */
  stamp(ch: Channel, m: Message, topicId: string | null | undefined, authorName: string): Message {
    if (m.threadRootId !== null) return m
    return {
      ...m,
      channelId: ch.id,
      signature: ch.signPosts ? authorName : null,
      tags: topicId ? [topicId] : [],
      alsoSentToRoom: false,
    }
  }

  /** My read mark moved: the posts it passed count my view, and the row's unread count goes down. */
  onRead(ch: Channel, seq: number) {
    for (const p of this.posts(ch.id)) if (p.seq <= seq) this.seen.add(p.id)
    this.changed(ch.id)
  }

  // ---- Feed ---------------------------------------------------------------------------------------------

  setPrefs(prefs: FeedPrefs) {
    this.prefs = prefs
    this.db.emit({ _tag: "FeedPrefsChanged", prefs })
    return prefs
  }

  /** The Feed's posts: see `feed.posts`. */
  feed(input: { folderId: string | null; channelId: string | null; before: FeedCursor | null; limit: number }) {
    let sources: Array<{ channelId: string; topics: ReadonlyArray<string> | null }>
    if (input.channelId !== null) {
      this.readable(input.channelId)
      sources = [{ channelId: input.channelId, topics: null }]
    } else {
      const mine = [...this.channels.keys()].filter((c) => {
        const m = this.mine(c)
        return m !== null && showsInFeed(m.showIn)
      })
      const followed = (c: string) => this.mine(c)?.topics ?? null
      if (input.folderId !== null) {
        const folder = this.db.folders.folders.find((f) => f.id === input.folderId)
        if (!folder) throw new FakeError("NotFound", "folder")
        const picked = new Map(folder.channels.map((x) => [x.channelId as string, x.topicIds]))
        sources = mine
          .filter((c) => folder.types.channels || picked.has(c))
          .map((c) => {
            const only = folder.types.channels ? null : (picked.get(c) ?? null)
            const mineTopics = followed(c)
            const topics =
              only === null ? mineTopics : mineTopics === null ? only : only.filter((t) => mineTopics.includes(t))
            return { channelId: c, topics }
          })
      } else sources = mine.map((c) => ({ channelId: c, topics: followed(c) }))
    }
    const before = input.before
    return sources
      .flatMap((s) => this.posts(s.channelId).filter((p) => followsTopic(s.topics, p)))
      .filter(
        (p) =>
          before === null || p.createdAt < before.createdAt || (p.createdAt === before.createdAt && p.id < before.id),
      )
      .sort((a, b) => b.createdAt - a.createdAt || (b.id < a.id ? -1 : 1))
      .slice(0, input.limit)
      .map((p) => this.db.read(p))
  }

  // ---- saved posts --------------------------------------------------------------------------------------

  /** A post I can read now: the channel is mine or public, or a link into a Group of mine shows its topic. */
  private readablePost(messageId: string): Message | null {
    const m = this.db.find(messageId)
    if (!m || !isPost(m)) return null
    return this.shows(m.channelId!, m) ? m : null
  }

  /** I can read this post, or a comment on it: the whole channel is open to me, or a link shows the post's topic. */
  shows(channelId: string, m: Message): boolean {
    if (this.mine(channelId) || this.get(channelId).visibility === "public") return true
    const post = m.threadRootId === null ? m : this.db.find(m.threadRootId)
    const topic = post ? topicOf(post) : null
    return this.myLinks(channelId).some((l) => l.topicIds === null || (topic !== null && l.topicIds.includes(topic)))
  }

  /** My saved posts I can still read, last saved first. */
  private savedList() {
    return [...this.saved]
      .flatMap(([messageId, savedAt]) => {
        const m = this.readablePost(messageId)
        return m ? [{ m, savedAt }] : []
      })
      .sort((a, b) => b.savedAt - a.savedAt || (b.m.id < a.m.id ? -1 : 1))
  }

  /** See `feed.saved`. */
  savedPosts(before: SavedCursor | null, limit: number): Array<SavedPost> {
    return this.savedList()
      .filter(
        ({ m, savedAt }) =>
          before === null || savedAt < before.savedAt || (savedAt === before.savedAt && m.id < before.id),
      )
      .slice(0, Math.min(limit, 100))
      .map(({ m, savedAt }) => ({ message: this.db.read(m), savedAt }))
  }

  savedIds() {
    return this.savedList().map(({ m }) => m.id)
  }

  setSaved(messageId: string, saved: boolean) {
    if (!saved) this.saved.delete(messageId)
    else if (!this.readablePost(messageId)) throw new FakeError("NotFound", "post")
    else if (!this.saved.has(messageId)) this.saved.set(messageId, this.db.now())
    this.db.emit({ _tag: "SavedPostChanged", messageId: id(messageId), saved })
  }

  /** May I read this channel conversation (for messages.list, threads, markRead)? */
  canReadConversation(c: Conversation) {
    return c.channelId !== null && this.canRead(c.channelId)
  }

  // ---- seed ---------------------------------------------------------------------------------------------

  /**
   * Nawah Dev (mine, topics, linked into Nawah Team), Tech Daily (busy, public, Feed only), Family (private, Chats
   * only, unsigned) and Design Weekly (public, not joined: the join preview at @designweekly).
   */
  seed() {
    const db = this.db
    const t0 = db.now()
    const MIN = 60_000
    const HOUR = 60 * MIN
    const DAY = 24 * HOUR
    const post = (
      ch: Channel,
      author: string,
      body: string,
      ago: number,
      extra: { topic?: string; views?: number; reactions?: Array<[string, Array<string>]>; signed?: boolean } = {},
    ) => {
      const m = db.insertMessage({ conversationId: ch.conversationId, authorId: author, body, createdAt: t0 - ago })
      const list = db.messages.get(ch.conversationId)!
      const name = db.people.get(author)?.displayName.split(" ")[0] ?? null
      const next: Message = {
        ...m,
        channelId: ch.id,
        signature: (extra.signed ?? ch.signPosts) ? name : null,
        tags: extra.topic ? [extra.topic] : [],
        reactions: (extra.reactions ?? []).map(([emoji, ids]) => ({
          emoji,
          memberIds: ids.map((x) => id(x)),
          sticker: null,
        })),
      }
      list[list.length - 1] = next
      this.views.set(next.id, extra.views ?? 0)
      return next
    }
    const comment = (root: Message, author: string, body: string, ago: number) =>
      db.insertMessage({
        conversationId: root.conversationId,
        authorId: author,
        body,
        threadRootId: root.id,
        createdAt: t0 - ago,
      })
    const readUpTo = (ch: Channel, back: number) => {
      const list = db.messages.get(ch.conversationId) ?? []
      const posts = list.filter(isPost)
      const mark = posts.at(-1 - back)?.seq ?? 0
      db.participants.get(ch.conversationId)!.set(db.meId, back === 0 ? (list.at(-1)?.seq ?? 0) : mark)
      for (const p of posts) if (p.seq <= mark || back === 0) this.seen.add(p.id)
    }
    const subscribe = (ch: Channel, who: ReadonlyArray<string>, showIn: ChannelShowIn = "both") => {
      for (const w of who) this.setMember(ch.id, w, "subscriber", t0 - 20 * DAY)
      const me = this.members.get(ch.id)!.get(db.meId)
      if (me) me.showIn = showIn
    }

    // Nawah Dev: mine, three topics, signed, linked into Nawah Team's Engineering section.
    const dev = this.add({
      key: "dev",
      name: "Nawah Dev",
      handle: "nawahdev",
      about: "Releases, tips and jobs from the Nawah team.",
      visibility: "public",
      ownerId: "p_ali",
      createdAt: t0 - 40 * DAY,
      signPosts: true,
      topics: [
        { id: "releases", name: "Releases", emoji: "🚀" },
        { id: "tips", name: "Tips", emoji: "💡" },
        { id: "jobs", name: "Jobs", emoji: "💼" },
      ],
      subscribers: 2418,
    })
    subscribe(dev, ["p_hussein", "p_hassan", "p_omar", "p_zahraa"], "both")
    this.setMember(dev.id, "p_hussein", "admin", t0 - 39 * DAY)
    post(dev, "p_hussein", "Folders are in: put chats in tabs, pin them, mute what's noisy.", 4 * DAY, {
      topic: "releases",
      views: 1630,
      reactions: [["🔥", ["p_hassan", "p_omar"]]],
    })
    post(dev, "p_ali", "We're hiring a React Native engineer who likes Effect. Remote, Riyadh time.", 3 * DAY, {
      topic: "jobs",
      views: 940,
    })
    const tip = post(dev, "p_ali", "Press ↑ in an empty composer to edit your last message.", 26 * HOUR, {
      topic: "tips",
      views: 1104,
      reactions: [["👍", ["p_hassan"]]],
    })
    comment(tip, "p_zahraa", "Didn't know that, nice!", 25 * HOUR)
    const v03 = post(
      dev,
      "p_ali",
      "**v0.3 is out.** Room kinds (Announcements, Forum), folders, and the first look at channels. Update your connector to 0.3.1.",
      40 * MIN,
      {
        topic: "releases",
        views: 1897,
        reactions: [
          ["🎉", ["p_hussein", "p_hassan", "p_omar"]],
          ["❤️", ["p_zahraa", "p_mama"]],
          ["🔥", ["p_hassan"]],
        ],
      },
    )
    comment(v03, "p_zahraa", "Forum tags are great. Can a Bot set them?", 35 * MIN)
    comment(v03, "p_hussein", "Yes, through the MCP tools in 0.3.1.", 30 * MIN)
    comment(v03, "p_hassan", "We linked it into our Group, works nicely.", 20 * MIN)
    comment(v03, "p_omar", "Does the connector update itself?", 5 * MIN)
    readUpTo(dev, 0)
    this.links.push({ channelId: dev.id, groupId: "g_team", sectionId: "s_eng", position: 10, topicIds: null })

    // Tech Daily: busy, public, unsigned, in my Feed only. Five posts I haven't read.
    const tech = this.add({
      key: "tech",
      name: "Tech Daily",
      handle: "techdaily",
      about: "Five links a day about software. No ads.",
      visibility: "public",
      ownerId: "p_hussein",
      createdAt: t0 - 300 * DAY,
      subscribers: 18240,
    })
    subscribe(tech, ["p_ali", "p_hassan"], "feed")
    const headlines = [
      "Effect 4.2 ships cluster sharding and a faster SQL driver.",
      "Bun 1.4: a built-in Postgres client, now 30% faster.",
      "Why we moved our mobile app to one React codebase.",
      "A field guide to CRDTs for chat apps.",
      "Postgres 18 beta: what changed for JSON.",
      "Five links for your Sunday: React 19.3, Tailwind 4.3, and three more.",
      "Design systems that age well: tokens first.",
      "The quiet comeback of RSS readers.",
      "Testing Effect services with @effect/vitest.",
      "How Telegram keeps channels fast at a million subscribers.",
    ]
    headlines.forEach((h, i) => {
      const p = post(tech, "p_hussein", h, (headlines.length - i) * 2.2 * HOUR, {
        views: 9000 + i * 137,
        reactions: i % 3 === 0 ? [["🔥", ["p_hassan"]]] : [],
      })
      if (i === headlines.length - 1) {
        comment(p, "p_hassan", "Great read, the part about sharding is gold.", HOUR)
        comment(p, "p_omar", "Anyone tried this with Bun?", 50 * MIN)
      }
    })
    readUpTo(tech, 5)
    // Two I saved for later.
    const techPosts = this.posts(tech.id)
    this.saved.set(techPosts[3]!.id, t0 - DAY)
    this.saved.set(techPosts[8]!.id, t0 - HOUR)

    // Family: private, invite only, unsigned (Mama's posts show the channel), in Chats only. Two unread.
    const family = this.add({
      key: "family",
      name: "Family news",
      handle: null,
      about: "Birthdays, trips and photos.",
      visibility: "private",
      ownerId: "p_mama",
      createdAt: t0 - 100 * DAY,
      subscribers: 9,
    })
    subscribe(family, ["p_ali", "p_zahraa"], "chats")
    post(family, "p_mama", "Dinner at our place on Friday, everyone welcome 🍲", 3 * DAY, { views: 8 })
    post(family, "p_mama", "Zahraa's graduation is on the 28th. Save the date!", 5 * HOUR, {
      views: 6,
      reactions: [["❤️", ["p_zahraa"]]],
    })
    post(family, "p_mama", "Kabsa recipe, as promised: rice, chicken, and patience.", 2 * HOUR, { views: 4 })
    readUpTo(family, 2)
    this.codes.set(family.id, "family-join")

    // Design Weekly: public, not joined. `channels.resolve("designweekly")` previews it.
    const design = this.add({
      key: "design",
      name: "Design Weekly",
      handle: "designweekly",
      about: "One good interface a day, explained.",
      visibility: "public",
      ownerId: "p_zahraa",
      createdAt: t0 - 60 * DAY,
      topics: [
        { id: "ui", name: "UI", emoji: "🎨" },
        { id: "type", name: "Type", emoji: "🔤" },
      ],
      subscribers: 5230,
    })
    post(design, "p_zahraa", "Glass over wallpaper: keep text on a solid layer.", DAY, { topic: "ui", views: 3100 })
    post(design, "p_zahraa", "IBM Plex Sans Arabic pairs well with Inter at the same x-height.", 6 * HOUR, {
      topic: "type",
      views: 2200,
    })
    this.codes.set(design.id, "design-weekly")
  }
}
