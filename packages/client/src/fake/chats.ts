// The fake server's search in every chat, notification levels, Room and thread mutes, and personal invite links: the
// same rules as ChatRpcs on the server.
import {
  type ChatRef,
  chatRefKey,
  type Conversation,
  countsUnread,
  type Message,
  type NotifyLevel,
  type PersonInvitePreview,
  type RoomNotify,
  type SearchCursor,
  type SearchHit,
  type SearchPage,
  searchText,
} from "@nawah/contracts"
import { messageText } from "../html.ts"
import type { FakeDb } from "./db.ts"
import { FakeError } from "./db.ts"

const newer = (a: SearchCursor, b: SearchCursor) => b.createdAt - a.createdAt || (b.id < a.id ? -1 : 1)

export class FakeChats {
  /** chatRefKey → level. */
  private readonly levels = new Map<string, NotifyLevel>()
  /** Thread root → muted until. */
  private readonly threads = new Map<string, number>()
  /** Personal invite codes → whose. Hussein's is there to try: /u/hussein. */
  readonly invites = new Map<string, string>([["hussein", "p_hussein"]])

  constructor(private readonly db: FakeDb) {}

  // ---- levels and mutes ---------------------------------------------------------------------------------

  /** The Group whose row shows this Room, when it is one I can see. */
  groupOfRoom(chat: ChatRef): string | null {
    if (chat._tag === "Group") return null
    const c = this.db.conversations.get(chat.id)
    return c?.kind === "room" && this.db.participants.get(c.id)?.has(this.db.meId) ? c.groupId : null
  }

  own(chat: ChatRef): NotifyLevel | null {
    return this.levels.get(chatRefKey(chat)) ?? null
  }

  /** What holds for a conversation: its own level, else its Group's. */
  levelOf(conversationId: string): NotifyLevel {
    const groupId = this.db.conversations.get(conversationId)?.groupId
    return (
      this.own({ _tag: "Conversation", id: conversationId as never }) ??
      (groupId ? this.own({ _tag: "Group", id: groupId }) : null) ??
      "all"
    )
  }

  setLevel(chat: ChatRef, level: NotifyLevel | null) {
    const groupId = this.groupOfRoom(chat)
    if (groupId === null) this.db.folders.requireChat(chat)
    if (level === null) this.levels.delete(chatRefKey(chat))
    else this.levels.set(chatRefKey(chat), level)
    this.db.emitHomeRow(groupId === null ? chat : { _tag: "Group", id: groupId })
  }

  /** A Room's own level and running mute. */
  roomNotify(conversationId: string): RoomNotify {
    const chat: ChatRef = { _tag: "Conversation", id: conversationId as never }
    const until = this.db.folders.mutedUntil(chat)
    return {
      conversationId: chat.id,
      level: this.own(chat),
      mutedUntil: until !== null && until > this.db.now() ? until : null,
    }
  }

  countsRoom(conversationId: string, state: { unread: boolean; mentioned: boolean }): boolean {
    const { mutedUntil } = this.roomNotify(conversationId)
    return countsUnread(state, this.levelOf(conversationId), mutedUntil, this.db.now())
  }

  threadMutedUntil(rootId: string): number | null {
    const until = this.threads.get(rootId)
    return until !== undefined && until > this.db.now() ? until : null
  }

  muteThread(rootId: string, until: number | null) {
    const { root, subscribed } = this.db.thread(rootId)
    if (root.threadRootId !== null || root.lastReplyAt === null) throw new FakeError("Invalid", "Not a thread")
    if (until !== null && until <= this.db.now()) throw new FakeError("Invalid", "Mute until a time in the future")
    if (until === null) this.threads.delete(rootId)
    else this.threads.set(rootId, until)
    this.db.emit({
      _tag: "ThreadSubscribed",
      conversationId: root.conversationId,
      rootMessageId: root.id,
      subscribed,
      mutedUntil: until,
    })
  }

  forgetThread(rootId: string) {
    this.threads.delete(rootId)
  }

  // ---- search -------------------------------------------------------------------------------------------

  private readable(c: Conversation): boolean {
    if (c.kind !== "channel") return this.db.participants.get(c.id)?.has(this.db.meId) === true
    if (c.channelId === null || !this.db.channels.canReadConversation(c)) return false
    // A public Channel I'm not in isn't one of my chats, unless a Group of mine shows it.
    return (
      this.db.channels.mine(c.channelId) !== null ||
      [...this.db.groups.keys()].some(
        (g) =>
          this.db.members.some((m) => m.groupId === g && m.memberId === this.db.meId) &&
          this.db.channels.linksOf(g).some((l) => l.channelId === c.channelId),
      )
    )
  }

  searchAll(query: string, before: SearchCursor | null, limit: number): SearchPage {
    const q = searchText(query.trim())
    if (q.length < 2) throw new FakeError("Invalid", "Type at least 2 characters")
    const size = Math.min(limit, 50)
    const found = [...this.db.conversations.values()]
      .filter((c) => this.readable(c))
      .flatMap((c) =>
        (this.db.messages.get(c.id) ?? []).filter(
          (m) => c.channelId === null || this.db.channels.shows(c.channelId, m),
        ),
      )
      .filter(
        (m: Message) =>
          m.deletedAt === null && !this.db.hidden.has(m.id) && (m.kind === "text" || m.kind === "bot-reply"),
      )
      .filter((m) => searchText(messageText(m)).includes(q) && (before === null || newer(before, m) < 0))
      .sort(newer)
    const hits = found.slice(0, size).map((m): SearchHit => {
      const conversation = this.db.conversations.get(m.conversationId)!
      const room = [...this.db.rooms.values()].find((r) => r.conversationId === conversation.id)
      const withId = [...(this.db.participants.get(conversation.id)?.keys() ?? [])].find((x) => x !== this.db.meId)
      return {
        message: this.db.read(m),
        conversation,
        title: room?.name ?? this.db.channels.byConversation(conversation.id)?.name ?? null,
        groupName: conversation.groupId ? (this.db.groups.get(conversation.groupId)?.name ?? null) : null,
        withId: room || conversation.kind === "channel" ? null : ((withId ?? null) as SearchHit["withId"]),
      }
    })
    const last = hits.at(-1)?.message
    return {
      hits,
      members: this.db.membersNamed(hits.flatMap((h) => [h.message.authorId, ...(h.withId ? [h.withId] : [])])),
      next: last && found.length > size ? { createdAt: last.createdAt, id: last.id } : null,
    }
  }

  // ---- my personal invite link --------------------------------------------------------------------------

  inviteCode(): string {
    return [...this.invites].find(([, who]) => who === this.db.meId)?.[0] ?? this.resetInvite()
  }

  resetInvite(): string {
    for (const [code, who] of this.invites) if (who === this.db.meId) this.invites.delete(code)
    const code = this.db.nextId("u").replace("_", "")
    this.invites.set(code, this.db.meId)
    return code
  }

  /** The same answer for a dead link and for a block, either way. */
  private ownerOf(code: string): string {
    const who = this.invites.get(code)
    if (who === undefined || this.db.blocked.has(who) || this.db.blockedMe.has(who))
      throw new FakeError("NotFound", "invite")
    return who
  }

  previewInvite(code: string): PersonInvitePreview {
    const { person } = this.db.personWithStatus(this.ownerOf(code))
    return {
      personId: person.id,
      displayName: person.displayName,
      avatarColor: person.avatarColor,
      photoUpdatedAt: person.photoUpdatedAt,
      mine: person.id === this.db.meId,
    }
  }

  openInvite(code: string): Conversation {
    const who = this.ownerOf(code)
    if (who === this.db.meId) throw new FakeError("Invalid", "You can't chat with yourself")
    return this.db.openChat(who, true)
  }
}
