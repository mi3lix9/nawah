// The fake server's Group life cycle: adding people, invite links, deleting and bringing back, and members page by page.
// The same rules as `GroupPeople`, `GroupInvites` and `GroupDeletion` on the server, with me as the only viewer.
import {
  type AddedPeople,
  type Conversation,
  DELETED_GROUP_MS,
  type DeletedGroup,
  type Group,
  type GroupMember,
  type InviteCard,
  type InviteCursor,
  type InviteEnd,
  type InviteList,
  type MemberCursor,
  type MemberPage,
  type Room,
} from "@nawah/contracts"
import type { FakeDb } from "./db.ts"
import { FakeError } from "./db.ts"

const id = <T>(s: string) => s as T

interface Parked {
  readonly deleted: DeletedGroup
  readonly members: ReadonlyArray<GroupMember>
  readonly rooms: ReadonlyArray<Room>
  readonly conversations: ReadonlyArray<Conversation>
  readonly participants: ReadonlyMap<string, Map<string, number>>
  readonly inbox: FakeDb["inbox"]
}

export class FakeGroupLife {
  private readonly stopped = new Set<string>()
  private readonly parked = new Map<string, Parked>()

  constructor(private readonly db: FakeDb) {}

  /** Why the link is dead; null: it works. */
  whyDead(code: string): InviteEnd | null {
    const invite = this.db.invites.get(code)
    if (!invite) return "unknown"
    if (this.stopped.has(code) || !this.db.groups.has(invite.groupId)) return "stopped"
    if (invite.expiresAt <= this.db.now()) return "ended"
    return invite.maxUses !== null && invite.uses >= invite.maxUses ? "used-up" : null
  }

  addPeople(groupId: string, personIds: ReadonlyArray<string>): AddedPeople {
    this.need(groupId, "CreateInvites")
    const added: Array<GroupMember> = []
    const skipped: Array<AddedPeople["skipped"][number]> = []
    for (const p of new Set(personIds)) {
      if (this.db.members.some((m) => m.groupId === groupId && m.memberId === p)) continue
      if (this.db.people.has(p) && this.db.canSee(p, "groupAdds") && !this.db.roleBook.isBanned(groupId, p)) {
        added.push(this.db.joinGroup(groupId, p))
        this.db.putIn.add(`${groupId} ${p}`)
      } else skipped.push(id(p))
    }
    return { added, skipped }
  }

  invites(groupId: string, after: InviteCursor | null, limit: number): InviteList {
    const all = this.visible(groupId)
      .sort((a, b) => b.expiresAt - a.expiresAt || (a.code < b.code ? 1 : -1))
      .filter(
        (i) =>
          after === null || i.expiresAt < after.expiresAt || (i.expiresAt === after.expiresAt && i.code < after.code),
      )
    const invites = all.slice(0, limit)
    const last = invites.at(-1)
    return {
      invites,
      people: [...new Set(invites.map((i) => i.createdBy))].map((p) => this.db.personWithStatus(p)),
      next: all.length > limit && last ? { expiresAt: last.expiresAt, code: last.code } : null,
    }
  }

  stopInvite(groupId: string, code: string) {
    if (!this.visible(groupId).some((i) => i.code === code)) throw new FakeError("NotFound", "invite")
    this.stopped.add(code)
  }

  /** The page of an invite link before sign-in. */
  card(code: string): InviteCard {
    const why = this.whyDead(code)
    if (why !== null) return { _tag: "Dead", why }
    const invite = this.db.invites.get(code)!
    const inside = this.db.members.filter((m) => m.groupId === invite.groupId)
    const by = inside.some((m) => m.memberId === (invite.createdBy as string))
      ? this.db.people.get(invite.createdBy)
      : undefined
    const photo = (of: string) => {
      const p = this.db.photos.get(of)
      return p ? `data:${p.contentType};base64,${p.data}` : null
    }
    return {
      _tag: "Works",
      group: {
        name: this.db.groups.get(invite.groupId)!.name,
        photo: photo(invite.groupId),
        memberCount: inside.filter((m) => m.memberId.startsWith("p_")).length,
      },
      invitedBy: by
        ? {
            name: by.displayName,
            avatarColor: by.avatarColor,
            photo: this.showsPhotoToAll(by.id) ? photo(by.id) : null,
          }
        : null,
      expiresAt: invite.expiresAt,
    }
  }

  remove(groupId: string): DeletedGroup {
    const { group } = this.db.groupInfo(groupId)
    if (group.ownerId !== this.db.meId) throw new FakeError("Forbidden", "Only the owner can delete this Group")
    if (this.db.myServer().homeGroupId === groupId)
      throw new FakeError("Forbidden", "A workspace's Group can't be deleted")
    const deletedAt = this.db.now()
    const rooms = [...this.db.rooms.values()].filter((r) => r.groupId === groupId)
    const cids = new Set<string>(rooms.map((r) => r.conversationId))
    const take = <T>(list: Array<T>, mine: (x: T) => boolean) => {
      const all = list.splice(0)
      list.push(...all.filter((x) => !mine(x)))
      return all.filter(mine)
    }
    const parked: Parked = {
      deleted: { group, deletedAt, goneAt: deletedAt + DELETED_GROUP_MS },
      members: take(this.db.members, (m) => m.groupId === groupId),
      rooms,
      conversations: [...cids].map((c) => this.db.conversations.get(c)!),
      participants: new Map([...cids].map((c) => [c, this.db.participants.get(c)!])),
      inbox: take(this.db.inbox, (i) => i.groupId === groupId || cids.has(i.conversationId ?? "")),
    }
    this.db.groups.delete(groupId)
    for (const r of rooms) this.db.rooms.delete(r.id)
    for (const c of cids) {
      this.db.conversations.delete(c)
      this.db.participants.set(c, new Map())
    }
    this.parked.set(groupId, parked)
    this.db.emit({ _tag: "HomeRowRemoved", conversationId: null, groupId: group.id })
    return parked.deleted
  }

  /** Mine, last deleted first, while they can be brought back. */
  list(): Array<DeletedGroup> {
    return [...this.parked.values()]
      .map((p) => p.deleted)
      .filter((d) => d.group.ownerId === this.db.meId && d.goneAt > this.db.now())
      .sort((a, b) => b.deletedAt - a.deletedAt)
  }

  restore(groupId: string): Group {
    const parked = this.parked.get(groupId)
    if (!parked || !this.list().includes(parked.deleted)) throw new FakeError("NotFound", "group")
    const { group } = parked.deleted
    this.parked.delete(groupId)
    this.db.groups.set(groupId, group)
    this.db.members.push(...parked.members)
    for (const r of parked.rooms) this.db.rooms.set(r.id, r)
    for (const c of parked.conversations) this.db.conversations.set(c.id, c)
    for (const [c, marks] of parked.participants) this.db.participants.set(c, marks)
    this.db.inbox.push(...parked.inbox)
    this.db.inbox.sort((a, b) => b.createdAt - a.createdAt)
    this.db.emitGroup(groupId)
    return group
  }

  memberPage(groupId: string, query: string, after: MemberCursor | null, limit: number): MemberPage {
    this.db.groupInfo(groupId)
    const wanted = query.trim().replace(/^@/, "").toLowerCase()
    const names = (memberId: string) => {
      const who = this.db.people.get(memberId) ?? this.db.bots.get(memberId)
      return [who?.displayName, who?.handle, this.db.contacts.get(memberId)?.name]
    }
    const matches = this.db.members
      .filter((m) => m.groupId === groupId && names(m.memberId).some((n) => (n ?? "").toLowerCase().includes(wanted)))
      .sort((a, b) => a.joinedAt - b.joinedAt || (a.memberId < b.memberId ? -1 : 1))
    const rest = matches.filter(
      (m) =>
        after === null || m.joinedAt > after.joinedAt || (m.joinedAt === after.joinedAt && m.memberId > after.memberId),
    )
    const members = rest.slice(0, limit)
    const shown = new Set<string>(members.map((m) => m.memberId))
    const everyone = this.db.groupMembers(groupId)
    const last = members.at(-1)
    return {
      members,
      profiles: {
        people: everyone.people.filter((p) => shown.has(p.person.id)),
        bots: everyone.bots.filter((b) => shown.has(b.bot.id)),
        guests: [],
        former: [],
      },
      total: matches.length,
      next: rest.length > limit && last ? { joinedAt: last.joinedAt, memberId: last.memberId } : null,
    }
  }

  private need(groupId: string, flag: "CreateInvites" | "ManageGroup") {
    if (!this.db.groupInfo(groupId).myPermissions.includes(flag))
      throw new FakeError("Forbidden", `You need the ${flag} permission to do this`)
  }

  /** The links that work and that I may see and stop: all of them with ManageGroup, else my own. */
  private visible(groupId: string) {
    const all = this.db.groupInfo(groupId).myPermissions.includes("ManageGroup")
    if (!all) this.need(groupId, "CreateInvites")
    return [...this.db.invites.values()].filter(
      (i) => i.groupId === groupId && this.whyDead(i.code) === null && (all || i.createdBy === this.db.meId),
    )
  }

  /** Someone who isn't signed in sees a photo only when it is for everybody, with nobody left out. */
  private showsPhotoToAll(personId: string) {
    const rule = personId === this.db.meId ? this.db.myPrivacy.photo : this.db.theirPrivacy.get(personId)?.photo
    return rule === undefined || (rule.base === "everybody" && rule.deny.length === 0)
  }
}
