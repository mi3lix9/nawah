import {
  type AgainstRules,
  bitOf,
  Conflict,
  Forbidden,
  Invalid,
  NotFound,
  type BotId,
  type ChannelLink,
  type ConversationId,
  type ConversationMembers,
  type Group,
  type GroupId,
  type GroupMember,
  type GroupPhoto,
  type GroupRole,
  type Invite,
  type InvitePreview,
  type NotifyLevel,
  type MemberId,
  type PermissionSet,
  type PrivateRoom,
  type PersonId,
  type Room,
  type RoomId,
  type RoomKind,
  type RoomTag,
  type RoomWithUnread,
  type Section,
  type SectionId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { AuthService } from "../auth/AuthService.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { WordFilter } from "../safety/WordFilter.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { activeMute, ConversationService } from "../conversations/ConversationService.ts"
import { eraseConversation } from "../conversations/erase.ts"
import { linksOfGroup } from "../channels/shared.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { lockBots, requireEverywhere, sendHome } from "../bots/kinds.ts"
import { signalGroupEvent } from "../automations/signal.ts"
import { GroupPermissions, inGroup, requireFlag, type RoomSync } from "../permissions/GroupPermissions.ts"
import { GroupEvents } from "./GroupEvents.ts"
import { GroupNotices } from "./GroupNotices.ts"
import { dropRows, goneMember, joinBotRows, joinRows, lockGroups, memberPersons, tellBotJoined } from "./membership.ts"
import { handOver, nextOwner, tellHandOver } from "./ownership.ts"
import { forgetParked, putAway } from "./parking.ts"
import { Privacy } from "../permissions/Privacy.ts"
import { asMember, asPerson, dedupe, newId, nonEmpty, now } from "../util.ts"
import { PhotoStore, photoBytes, storedPhoto } from "./PhotoStore.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { unreadMain } from "../messages/hides.ts"
import { publishMessage } from "../messages/publish.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "../messages/rows.ts"

interface GroupRow {
  readonly id: string
  readonly name: string
  readonly ownerId: string
  readonly photoUpdatedAt: number | null
  readonly createdAt: number
}
interface SectionRow {
  readonly id: string
  readonly groupId: string
  readonly name: string
  readonly position: number
}
interface RoomRow {
  readonly id: string
  readonly groupId: string
  readonly sectionId: string | null
  readonly conversationId: string
  readonly name: string
  readonly topic: string | null
  readonly icon: string | null
  readonly position: number
  readonly kind: string
  readonly tags: ReadonlyArray<RoomTag>
}
interface MemberRow {
  readonly groupId: string
  readonly memberId: string
  readonly role: string
  readonly joinedAt: number
  /** Absent on a row just inserted: a new member holds no role beyond `@everyone`. */
  readonly roleIds?: ReadonlyArray<string>
}

const toGroup = (r: GroupRow): Group => ({
  id: r.id as GroupId,
  name: r.name,
  ownerId: r.ownerId as PersonId,
  photoUpdatedAt: r.photoUpdatedAt,
  createdAt: r.createdAt,
})
const toSection = (r: SectionRow): Section => ({
  id: r.id as SectionId,
  groupId: r.groupId as GroupId,
  name: r.name,
  position: r.position,
})
const toRoom = (r: RoomRow): Room => ({
  id: r.id as RoomId,
  groupId: r.groupId as GroupId,
  sectionId: r.sectionId as SectionId | null,
  conversationId: r.conversationId as ConversationId,
  name: r.name,
  topic: r.topic,
  icon: r.icon,
  position: r.position,
  kind: r.kind as RoomKind,
  tags: r.tags,
})
const toMember = (r: MemberRow): GroupMember => ({
  groupId: r.groupId as GroupId,
  memberId: r.memberId as MemberId,
  role: r.role as GroupRole,
  joinedAt: r.joinedAt,
  roleIds: (r.roleIds ?? []) as GroupMember["roleIds"],
})

const GROUP_COLUMNS = "id, name, owner_id, photo_updated_at, created_at"
const ROOM_COLUMNS =
  "r.id, r.group_id, r.section_id, r.conversation_id, r.name, r.topic, r.icon, r.position, r.kind, r.tags"
/** `gm`'s columns and the ids of the roles the member holds. */
const MEMBER_COLUMNS = `gm.group_id, gm.member_id, gm.role, gm.joined_at,
  COALESCE((SELECT array_agg(mr.role_id ORDER BY mr.role_id) FROM group_member_roles mr
            WHERE mr.group_id = gm.group_id AND mr.member_id = gm.member_id), '{}') AS role_ids`
const MEMBER_CAP = 500
/** A tag id fits the contract's 32 characters. */
const newTagId = () => `t_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`
const INVITE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"
const inviteCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join("")

const notInWorkspace = new Forbidden({ message: "Only people in this workspace can be in its Groups" })

/** Where a Group's photo is in the PhotoStore. */
export const photoKey = (groupId: string) => `groups/${groupId}`

export class GroupService extends Context.Service<
  GroupService,
  {
    create(
      me: PersonId,
      name: string,
      firstRoomName: string,
      memberIds: ReadonlyArray<PersonId>,
    ): Effect.Effect<
      { group: Group; room: Room; skipped: Array<PersonId> },
      NotFound | Invalid | Forbidden | AgainstRules
    >
    update(me: PersonId, groupId: GroupId, name: string): Effect.Effect<Group, NotFound | Forbidden | AgainstRules>
    /** `null` removes the photo. */
    setPhoto(
      me: PersonId,
      groupId: GroupId,
      photo: GroupPhoto | null,
    ): Effect.Effect<Group, NotFound | Forbidden | Invalid>
    photo(me: PersonId, groupId: GroupId): Effect.Effect<GroupPhoto, NotFound | Forbidden>
    get(
      me: PersonId,
      groupId: GroupId,
    ): Effect.Effect<
      {
        group: Group
        sections: Array<Section>
        rooms: Array<RoomWithUnread>
        members: Array<GroupMember>
        me: GroupMember
        myPermissions: PermissionSet
        channelLinks: Array<ChannelLink>
      },
      NotFound | Forbidden
    >
    members(me: PersonId, groupId: GroupId): Effect.Effect<ConversationMembers, NotFound | Forbidden>
    createSection(me: PersonId, groupId: GroupId, name: string): Effect.Effect<Section, NotFound | Forbidden>
    updateSection(me: PersonId, sectionId: SectionId, name: string): Effect.Effect<Section, NotFound | Forbidden>
    deleteSection(me: PersonId, sectionId: SectionId): Effect.Effect<void, NotFound | Forbidden>
    createRoom(
      me: PersonId,
      groupId: GroupId,
      name: string,
      sectionId: SectionId | null,
      topic: string | null,
      icon: string | null,
      /** Only these see the room (the maker too); null: everyone in the Group. */
      priv?: PrivateRoom | null,
      /** Fixed for life; default chat. Announcements deny `@everyone` SendMessages. */
      kind?: RoomKind,
    ): Effect.Effect<Room, NotFound | Forbidden | Invalid | Conflict>
    updateRoom(
      me: PersonId,
      roomId: RoomId,
      name: string,
      topic: string | null,
      /** undefined keeps the room's icon. */
      icon: string | null | undefined,
      /** A forum room's whole tag list (null id: new tag); undefined keeps it. */
      tags?: ReadonlyArray<{ id: string | null; name: string }>,
    ): Effect.Effect<Room, NotFound | Forbidden | Invalid | Conflict>
    moveRoom(
      me: PersonId,
      roomId: RoomId,
      sectionId: SectionId | null,
      position: number,
    ): Effect.Effect<Room, NotFound | Forbidden | Invalid>
    /** Needs ManageRooms; its messages go too. A Group keeps at least one room. */
    deleteRoom(me: PersonId, roomId: RoomId): Effect.Effect<void, NotFound | Forbidden | Invalid>
    createInvite(
      me: PersonId,
      groupId: GroupId,
      expiresInMs: number,
      maxUses: number | null,
    ): Effect.Effect<Invite, NotFound | Forbidden>
    previewInvite(code: string): Effect.Effect<InvitePreview, NotFound | Invalid>
    join(me: PersonId, code: string): Effect.Effect<Group, NotFound | Invalid | Conflict | Forbidden>
    /**
     * The database half of a join, for a caller's own transaction (an account made with its membership); call
     * `announceJoin` once that commits. By invite code, whose use counts, or straight into a Group: no permission
     * check there, callers decide. A banned person is refused either way, and in a workspace whoever isn't in the main
     * Group is refused by every other one. `addedBy`: someone else puts them in, which is
     * kept, and refused when they left by themselves; left out, they come by themselves.
     */
    admit(
      me: PersonId,
      by: { readonly code: string } | { readonly groupId: GroupId; readonly addedBy?: PersonId },
    ): Effect.Effect<GroupMember, NotFound | Invalid | Conflict | Forbidden>
    /** Tells people, the join room and automations about a member `admit` added. `by`: who added them, if they didn't join themselves. */
    announceJoin(member: GroupMember, by?: PersonId): Effect.Effect<Group>
    /**
     * The workspace's Group (specs/server-owner/SPEC.md §3), for the transaction that claims the server: rooms
     * `announcements` and `general`, where joins show. No permission check: callers decide.
     */
    createHome(owner: PersonId, name: string): Effect.Effect<GroupId>
    addBot(
      me: PersonId,
      groupId: GroupId,
      botId: BotId,
    ): Effect.Effect<GroupMember, NotFound | Forbidden | Conflict | Invalid>
    /** Answers the Bots that moved with it, like `leave` and `evict`: `settleBots` stops their turns. */
    removeMember(
      me: PersonId,
      groupId: GroupId,
      memberId: MemberId,
    ): Effect.Effect<ReadonlyArray<BotId>, NotFound | Forbidden | Invalid>
    leave(me: PersonId, groupId: GroupId): Effect.Effect<ReadonlyArray<BotId>, NotFound | Forbidden | Invalid>
    /**
     * Takes the member out of the Group (rooms, roles, their overwrites and Inbox items there) and tells people. The
     * Bots a person made for this Group alone go with them; from a workspace's other Groups, all their Bots. A person
     * taken out of the workspace's main Group is signed out and their computers disconnected at once, every invite to
     * the Group stops working, and in the same transaction they leave every other Group (specs/workspace-groups §2).
     * Invalid for the Group's owner. `alsoInTransaction` runs in the same transaction (a ban writes its row there). No permission check: callers decide.
     */
    evict(
      groupId: GroupId,
      memberId: string,
      alsoInTransaction?: Effect.Effect<unknown>,
    ): Effect.Effect<ReadonlyArray<BotId>, Invalid>
  }
>()("@nawah/server/groups/GroupService") {
  static readonly layer = Layer.effect(
    GroupService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const filter = yield* WordFilter
      const auth = yield* AuthService
      const connectors = yield* ConnectorService
      const conversations = yield* ConversationService
      const events = yield* LiveEvents
      const store = yield* PhotoStore
      const permissions = yield* GroupPermissions
      const groupEvents = yield* GroupEvents
      const notices = yield* GroupNotices
      const privacy = yield* Privacy
      const stickers = yield* StickerService

      /** NotFound if the Group doesn't exist. */
      const loadGroup = Effect.fnUntraced(function* (groupId: GroupId) {
        const [g] = yield* sql<GroupRow>`SELECT ${sql.unsafe(GROUP_COLUMNS)} FROM groups WHERE id = ${groupId}`.pipe(
          Effect.orDie,
        )
        if (!g) return yield* new NotFound({ what: "group", id: groupId })
        return toGroup(g)
      })

      const snapshot = Effect.fnUntraced(function* (groupId: GroupId) {
        const [g] = yield* sql<GroupRow>`SELECT ${sql.unsafe(GROUP_COLUMNS)} FROM groups WHERE id = ${groupId}`
        const sections =
          yield* sql<SectionRow>`SELECT id, group_id, name, position FROM sections WHERE group_id = ${groupId} ORDER BY position`
        const rooms =
          yield* sql<RoomRow>`SELECT ${sql.unsafe(ROOM_COLUMNS)} FROM rooms r WHERE r.group_id = ${groupId} ORDER BY r.position`
        return { group: toGroup(g!), sections: sections.map(toSection), rooms: rooms.map(toRoom) }
      }, Effect.orDie)

      /** Each person gets the Group with the rooms they can see. */
      const publishGroup = (groupId: GroupId) => groupEvents.publish(groupId)

      const publishHomeRow = (personId: PersonId, groupId: GroupId) =>
        conversations
          .groupRow(personId, groupId)
          .pipe(
            Effect.flatMap((row) => (row ? events.publish([personId], { _tag: "HomeRowUpserted", row }) : Effect.void)),
          )

      /** The Group's name or photo changed: its people get the Group and their home rows. */
      const publishChange = Effect.fnUntraced(function* (groupId: GroupId) {
        const group = yield* publishGroup(groupId)
        yield* Effect.forEach(yield* memberPersons(sql, groupId), (p) => publishHomeRow(p, groupId), { discard: true })
        return group
      })

      const nameTaken = (groupId: GroupId, name: string, exceptRoom: RoomId | null) =>
        sql`SELECT 1 FROM rooms WHERE group_id = ${groupId} AND name = ${name} AND id IS DISTINCT FROM ${exceptRoom}`.pipe(
          Effect.map((r) => r.length > 0),
          Effect.orDie,
        )

      /** New room: a Conversation whose participants are every member of the Group (people and Bots). */
      const insertRoom = Effect.fnUntraced(function* (
        groupId: GroupId,
        name: string,
        sectionId: SectionId | null,
        topic: string | null,
        icon: string | null = null,
        priv: { roleIds: ReadonlyArray<string>; memberIds: ReadonlyArray<string> } | null = null,
        kind: RoomKind = "chat",
      ) {
        // Joins and new rooms exclude each other, so a member is never missed by a room being made.
        yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`
        // Under the lock, so two creates of one name can't both pass (the unique index is the backstop).
        if (yield* nameTaken(groupId, name, null))
          return yield* new Conflict({ message: "A room with this name exists" })
        const t = yield* now
        const roomId = newId("r") as RoomId
        const conversationId = newId("c") as ConversationId
        yield* sql`INSERT INTO conversations (id, kind, room_id, group_id, created_at) VALUES (${conversationId}, 'room', ${roomId}, ${groupId}, ${t})`
        const [{ position }] = (yield* sql<{
          position: number
        }>`SELECT COALESCE(max(position), 0) + 1 AS position FROM rooms WHERE group_id = ${groupId}`) as [
          { position: number },
        ]
        yield* sql`INSERT INTO rooms (id, group_id, section_id, conversation_id, name, topic, icon, position, kind)
                   VALUES (${roomId}, ${groupId}, ${sectionId}, ${conversationId}, ${name}, ${topic}, ${icon}, ${position}, ${kind})`
        if (priv !== null || kind === "announcements") {
          const everyone = yield* sql<{
            id: string
          }>`SELECT id FROM group_roles WHERE group_id = ${groupId} AND everyone`
          const view = bitOf("ViewRoom").toString()
          const send = bitOf("SendMessages")
          // One row per target: a private announcements room denies both in the `@everyone` row.
          const deny = (priv !== null ? bitOf("ViewRoom") : 0n) | (kind === "announcements" ? send : 0n)
          const access = priv ?? { roleIds: [], memberIds: [] }
          yield* sql`INSERT INTO group_overwrites ${sql.insert([
            {
              group_id: groupId,
              scope_kind: "room",
              scope_id: roomId,
              target_kind: "role",
              target_id: everyone[0]!.id,
              allow: "0",
              deny: deny.toString(),
            },
            ...access.roleIds.map((id) => ({
              group_id: groupId,
              scope_kind: "room",
              scope_id: roomId,
              target_kind: "role",
              target_id: id,
              allow: view,
              deny: "0",
            })),
            ...access.memberIds.map((id) => ({
              group_id: groupId,
              scope_kind: "room",
              scope_id: roomId,
              target_kind: "member",
              target_id: id,
              allow: view,
              deny: "0",
            })),
          ] as never)}`
        }
        // Everyone who can view it, unread from the first message.
        yield* permissions.syncRoom(roomId, { newcomers: "from-start" }).pipe(Effect.orDie)
        const [row] = yield* sql<RoomRow>`SELECT ${sql.unsafe(ROOM_COLUMNS)} FROM rooms r WHERE r.id = ${roomId}`
        return toRoom(row!)
      })

      /** In a transaction: the Group with its roles and first members, and no room yet. */
      const insertGroup = Effect.fnUntraced(function* (
        owner: PersonId,
        name: string,
        others: ReadonlyArray<PersonId> = [],
      ) {
        const t = yield* now
        const groupId = newId("g") as GroupId
        yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES (${groupId}, ${name}, ${owner}, ${t})`
        yield* permissions.seedRoles(groupId)
        yield* sql`INSERT INTO group_members ${sql.insert(
          nonEmpty([
            { group_id: groupId, member_id: owner, role: "owner", joined_at: t, added_by: null },
            ...others.map((m) => ({ group_id: groupId, member_id: m, role: "member", joined_at: t, added_by: owner })),
          ]),
        )}`
        return groupId
      })

      const createHome = Effect.fn("GroupService.createHome")(function* (owner: PersonId, name: string) {
        const groupId = yield* insertGroup(owner, name)
        yield* insertRoom(groupId, "announcements", null, null, null, null, "announcements")
        const general = yield* insertRoom(groupId, "general", null, null)
        yield* sql`UPDATE groups SET join_room_id = ${general.id} WHERE id = ${groupId}`
        return groupId
      }, Effect.orDie)

      const create = Effect.fn("GroupService.create")(function* (
        me: PersonId,
        name: string,
        firstRoomName: string,
        memberIds: ReadonlyArray<PersonId>,
      ) {
        if (!(yield* workspace.mine(me)).canCreateGroups)
          return yield* new Forbidden({ message: "You can't make Groups on this server" })
        yield* filter.check([name])
        const asked = dedupe(memberIds).filter((p) => p !== me)
        if (asked.length > 49) return yield* new Invalid({ message: "A Group made with people has at most 50" })
        if (asked.length > 0) {
          const found = new Set(
            (yield* sql<{ id: string }>`SELECT id FROM people WHERE ${sql.in("id", asked)}
                AND ${workspace.isMember(sql`people.id`)}`.pipe(Effect.orDie)).map((r) => r.id),
          )
          const missing = asked.filter((p) => !found.has(p))
          if (missing.length > 0) return yield* new NotFound({ what: "person", id: missing.join(",") })
        }
        // Someone whose "Who can add me to Groups" excludes me (or who blocked me) is left out, and the creator is told.
        const allowed = yield* privacy.visibleTargets(me, asked, "groupAdds")
        const others = asked.filter((p) => allowed.has(p))
        const skipped = asked.filter((p) => !allowed.has(p))
        const room = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // Someone may have left the workspace just now.
              const still = yield* workspace.hold([me, ...others])
              if (!still.has(me)) return yield* notInWorkspace
              const groupId = yield* insertGroup(
                me,
                name,
                others.filter((p) => still.has(p)),
              )
              return yield* insertRoom(groupId, firstRoomName, null, null)
            }),
          )
          .pipe(Effect.catchTag(["SqlError", "Conflict"], Effect.die))
        const groupId = room.groupId
        const snap = yield* snapshot(groupId)
        yield* Effect.forEach(yield* memberPersons(sql, groupId), (p) => publishHomeRow(p, groupId), { discard: true })
        return { group: snap.group, room, skipped }
      })

      const update = Effect.fn("GroupService.update")(function* (me: PersonId, groupId: GroupId, name: string) {
        yield* permissions.require(inGroup(groupId), me, "ManageGroup")
        const [was] = yield* sql<{ name: string }>`SELECT name FROM groups WHERE id = ${groupId}`.pipe(Effect.orDie)
        if (was?.name !== name) yield* filter.check([name])
        yield* sql`UPDATE groups SET name = ${name} WHERE id = ${groupId}`.pipe(Effect.orDie)
        const group = yield* publishChange(groupId)
        if (was && was.name !== name) yield* notices.post(groupId, { type: "renamed", actor: asMember(me), name })
        return group
      })

      const setPhoto = Effect.fn("GroupService.setPhoto")(function* (
        me: PersonId,
        groupId: GroupId,
        photo: GroupPhoto | null,
      ) {
        yield* permissions.require(inGroup(groupId), me, "ManageGroup")
        if (photo === null) {
          yield* store.remove(photoKey(groupId))
          yield* sql`UPDATE groups SET photo_updated_at = NULL WHERE id = ${groupId}`.pipe(Effect.orDie)
        } else {
          const bytes = yield* photoBytes(store, photo, "Group photos need a bucket (S3_*)")
          yield* store.put(photoKey(groupId), bytes)
          const t = yield* now
          // Strictly increasing, since clients cache the photo by this value.
          yield* sql`UPDATE groups SET photo_updated_at = GREATEST(COALESCE(photo_updated_at, 0) + 1, ${t}) WHERE id = ${groupId}`.pipe(
            Effect.orDie,
          )
        }
        const group = yield* publishChange(groupId)
        yield* notices.post(groupId, { type: "photo", actor: asMember(me), removed: photo === null })
        return group
      })

      const photo = Effect.fn("GroupService.photo")(function* (me: PersonId, groupId: GroupId) {
        yield* permissions.requireMember(groupId, me)
        const group = yield* loadGroup(groupId)
        const found = group.photoUpdatedAt === null ? null : yield* storedPhoto(store, photoKey(groupId))
        if (!found) return yield* new NotFound({ what: "photo", id: groupId })
        return found
      })

      const get = Effect.fn("GroupService.get")(function* (me: PersonId, groupId: GroupId) {
        yield* permissions.requireMember(groupId, me)
        const group = yield* loadGroup(groupId)
        const perms = yield* permissions.overview(groupId, me)
        const at = yield* now
        const sections =
          yield* sql<SectionRow>`SELECT id, group_id, name, position FROM sections WHERE group_id = ${groupId} ORDER BY position`.pipe(
            Effect.orDie,
          )
        const rooms = yield* sql<
          RoomRow & { unread: boolean; mentioned: boolean; level: NotifyLevel | null; mutedUntil: number | null }
        >`
          SELECT ${sql.unsafe(ROOM_COLUMNS)}, ${unreadMain(sql)} AS unread, (p.last_mention_seq > p.last_read_seq) AS mentioned,
                 cl.level, mu.muted_until
          FROM rooms r JOIN conversations c ON c.id = r.conversation_id
          JOIN participants p ON p.conversation_id = c.id AND p.member_id = ${me}
          LEFT JOIN chat_levels cl ON cl.person_id = p.member_id AND cl.conversation_id = c.id
          LEFT JOIN chat_mutes mu ON mu.person_id = p.member_id AND mu.conversation_id = c.id
          WHERE r.group_id = ${groupId} ORDER BY r.position`.pipe(Effect.orDie)
        const members = yield* sql<MemberRow>`
          SELECT ${sql.unsafe(MEMBER_COLUMNS)} FROM group_members gm WHERE gm.group_id = ${groupId}
          ORDER BY gm.joined_at, gm.member_id LIMIT ${MEMBER_CAP}`.pipe(Effect.orDie)
        const mine =
          members.find((m) => m.memberId === me) ??
          (yield* sql<MemberRow>`
          SELECT ${sql.unsafe(MEMBER_COLUMNS)} FROM group_members gm WHERE gm.group_id = ${groupId} AND gm.member_id = ${me}`.pipe(
            Effect.orDie,
          ))[0]!
        return {
          group,
          sections: sections.map(toSection),
          rooms: rooms.map((r): RoomWithUnread => ({
            room: toRoom(r),
            unread: r.unread,
            mentioned: r.mentioned,
            myPermissions: perms.rooms.get(r.id as RoomId) ?? [],
            level: r.level,
            mutedUntil: activeMute(r.mutedUntil, at),
          })),
          members: members.map(toMember),
          me: toMember(mine),
          myPermissions: perms.group,
          channelLinks: yield* linksOfGroup(sql, groupId).pipe(Effect.orDie),
        }
      })

      const members = Effect.fn("GroupService.members")(function* (me: PersonId, groupId: GroupId) {
        yield* permissions.requireMember(groupId, me)
        const ids = yield* sql<{
          memberId: string
        }>`SELECT member_id FROM group_members WHERE group_id = ${groupId} ORDER BY joined_at LIMIT ${MEMBER_CAP}`.pipe(
          Effect.orDie,
        )
        return yield* conversations.membersOf(
          ids.map((r) => r.memberId),
          me,
        )
      })

      const createSection = Effect.fn("GroupService.createSection")(function* (
        me: PersonId,
        groupId: GroupId,
        name: string,
      ) {
        yield* permissions.require(inGroup(groupId), me, "ManageRooms")
        const id = newId("s")
        const [row] = yield* sql<SectionRow>`
          INSERT INTO sections (id, group_id, name, position)
          VALUES (${id}, ${groupId}, ${name}, (SELECT COALESCE(max(position), 0) + 1 FROM sections WHERE group_id = ${groupId}))
          RETURNING id, group_id, name, position`.pipe(Effect.orDie)
        yield* publishGroup(groupId)
        return toSection(row!)
      })

      const sectionGroup = Effect.fnUntraced(function* (sectionId: SectionId) {
        const [row] =
          yield* sql<SectionRow>`SELECT id, group_id, name, position FROM sections WHERE id = ${sectionId}`.pipe(
            Effect.orDie,
          )
        if (!row) return yield* new NotFound({ what: "section", id: sectionId })
        return row
      })

      const updateSection = Effect.fn("GroupService.updateSection")(function* (
        me: PersonId,
        sectionId: SectionId,
        name: string,
      ) {
        const section = yield* sectionGroup(sectionId)
        yield* permissions.require(inGroup(section.groupId as GroupId), me, "ManageRooms")
        yield* sql`UPDATE sections SET name = ${name} WHERE id = ${sectionId}`.pipe(Effect.orDie)
        yield* publishGroup(section.groupId as GroupId)
        return toSection({ ...section, name })
      })

      /** Its rooms stay in the Group with no section (the foreign key sets null). */
      const deleteSection = Effect.fn("GroupService.deleteSection")(function* (me: PersonId, sectionId: SectionId) {
        const section = yield* sectionGroup(sectionId)
        yield* permissions.require(inGroup(section.groupId as GroupId), me, "ManageRooms")
        // Its rooms lose the Section's overwrites, so who can see them may change.
        const syncs = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const inside = yield* sql<{ id: string }>`SELECT id FROM rooms WHERE section_id = ${sectionId}`
              yield* sql`DELETE FROM group_overwrites WHERE scope_kind = 'section' AND scope_id = ${sectionId}`
              yield* sql`DELETE FROM sections WHERE id = ${sectionId}`
              const out: Array<RoomSync> = []
              for (const r of inside) out.push(yield* permissions.syncRoom(r.id as RoomId).pipe(Effect.orDie))
              yield* groupEvents.purgeInbox(out)
              return out
            }),
          )
          .pipe(Effect.orDie)
        yield* publishGroup(section.groupId as GroupId)
        yield* groupEvents.afterSync(section.groupId as GroupId, syncs)
      })

      const checkSection = Effect.fnUntraced(function* (groupId: GroupId, sectionId: SectionId | null) {
        if (sectionId === null) return
        const rows = yield* sql`SELECT 1 FROM sections WHERE id = ${sectionId} AND group_id = ${groupId}`.pipe(
          Effect.orDie,
        )
        if (rows.length === 0) return yield* new Invalid({ message: "Section is not in this Group" })
      })

      const createRoom = Effect.fn("GroupService.createRoom")(function* (
        me: PersonId,
        groupId: GroupId,
        name: string,
        sectionId: SectionId | null,
        topic: string | null,
        icon: string | null,
        priv: PrivateRoom | null = null,
        kind: RoomKind = "chat",
      ) {
        yield* permissions.require(inGroup(groupId), me, "ManageRooms")
        yield* checkSection(groupId, sectionId)
        let access: { roleIds: ReadonlyArray<string>; memberIds: ReadonlyArray<string> } | null = null
        if (priv !== null) {
          // A room is made private for people who can see rooms; the maker always stays in it.
          yield* permissions.require(inGroup(groupId), me, "ViewRoom")
          const roleIds = dedupe(priv.roleIds as ReadonlyArray<string>)
          const memberIds = dedupe([...(priv.memberIds as ReadonlyArray<string>), me as string])
          if (roleIds.length > 0) {
            const found = yield* sql<{ id: string }>`
              SELECT id FROM group_roles WHERE group_id = ${groupId} AND NOT everyone AND ${sql.in("id", roleIds)}`.pipe(
              Effect.orDie,
            )
            if (found.length !== roleIds.length) return yield* new Invalid({ message: "A role is not in this Group" })
          }
          const members = yield* sql<{ memberId: string }>`
            SELECT member_id FROM group_members WHERE group_id = ${groupId} AND ${sql.in("member_id", memberIds)}`.pipe(
            Effect.orDie,
          )
          if (members.length !== memberIds.length)
            return yield* new Invalid({ message: "A member is not in this Group" })
          access = { roleIds, memberIds }
        }
        const room = yield* sql
          .withTransaction(insertRoom(groupId, name, sectionId, topic, icon, access, kind))
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* publishGroup(groupId)
        return room
      })

      const roomGroup = Effect.fnUntraced(function* (roomId: RoomId) {
        const [row] = yield* sql<RoomRow>`SELECT ${sql.unsafe(ROOM_COLUMNS)} FROM rooms r WHERE r.id = ${roomId}`.pipe(
          Effect.orDie,
        )
        if (!row) return yield* new NotFound({ what: "room", id: roomId })
        return row
      })

      /**
       * The room's next tag list from the asked one: ids kept, null ids made. Names are unique ignoring case
       * (Conflict), ids must be the room's own and appear once (Invalid).
       */
      const nextTags = Effect.fnUntraced(function* (
        room: RoomRow,
        asked: ReadonlyArray<{ id: string | null; name: string }>,
      ) {
        if (room.kind !== "forum") return yield* new Invalid({ message: "Only a forum room has tags" })
        const known = new Set(room.tags.map((t) => t.id))
        const seenIds = new Set<string>()
        const seenNames = new Set<string>()
        const next: Array<RoomTag> = []
        for (const t of asked) {
          if (t.id !== null) {
            if (!known.has(t.id)) return yield* new Invalid({ message: "Unknown tag" })
            if (seenIds.has(t.id)) return yield* new Invalid({ message: "A tag is listed twice" })
            seenIds.add(t.id)
          }
          const key = t.name.toLowerCase()
          if (seenNames.has(key)) return yield* new Conflict({ message: "Two tags have this name" })
          seenNames.add(key)
          next.push({ id: t.id ?? newTagId(), name: t.name })
        }
        return next
      })

      const updateRoom = Effect.fn("GroupService.updateRoom")(function* (
        me: PersonId,
        roomId: RoomId,
        name: string,
        topic: string | null,
        iconOrKeep: string | null | undefined,
        askedTags?: ReadonlyArray<{ id: string | null; name: string }>,
      ) {
        const room = yield* roomGroup(roomId)
        const icon = iconOrKeep === undefined ? room.icon : iconOrKeep
        yield* permissions.require(inGroup(room.groupId as GroupId), me, "ManageRooms")
        if (yield* nameTaken(room.groupId as GroupId, name, roomId))
          return yield* new Conflict({ message: "A room with this name exists" })
        const tags = askedTags === undefined ? room.tags : yield* nextTags(room, askedTags)
        const kept = new Set(tags.map((t) => t.id))
        const removed = room.tags.filter((t) => !kept.has(t.id)).map((t) => t.id)
        // Two renames to one name: the unique index lets one win.
        const stripped = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`UPDATE rooms SET name = ${name}, topic = ${topic}, icon = ${icon}, tags = ${JSON.stringify(tags)}::jsonb WHERE id = ${roomId}`
              if (removed.length === 0) return [] as ReadonlyArray<{ id: string }>
              // A deleted tag leaves the room's Posts.
              return yield* sql<{ id: string }>`
                UPDATE messages SET tags = array(SELECT t FROM unnest(tags) t WHERE t <> ALL(${removed}::text[]))
                WHERE conversation_id = ${room.conversationId} AND tags && ${removed}::text[] RETURNING id`
            }),
          )
          .pipe(
            Effect.catchTag("SqlError", (e) =>
              Effect.flatMap(nameTaken(room.groupId as GroupId, name, roomId), (taken) =>
                taken ? Effect.fail(new Conflict({ message: "A room with this name exists" })) : Effect.die(e),
              ),
            ),
          )
        // Every Post that lost a tag is republished (one query for all, then one event each): bounded by the room's Posts.
        if (stripped.length > 0) {
          const rows = yield* sql<MessageRow>`
            SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE ${sql.in(
              "m.id",
              stripped.map((r) => r.id),
            )}`.pipe(Effect.orDie)
          const persons = yield* conversations.participantPersons(room.conversationId as ConversationId)
          for (const m of yield* loadMessages(sql, rows).pipe(Effect.orDie))
            yield* publishMessage(sql, events, persons, m)
        }
        yield* publishGroup(room.groupId as GroupId)
        return toRoom({ ...room, name, topic, icon, tags })
      })

      const moveRoom = Effect.fn("GroupService.moveRoom")(function* (
        me: PersonId,
        roomId: RoomId,
        sectionId: SectionId | null,
        position: number,
      ) {
        const room = yield* roomGroup(roomId)
        yield* permissions.require(inGroup(room.groupId as GroupId), me, "ManageRooms")
        yield* checkSection(room.groupId as GroupId, sectionId)
        // A new Section brings its own overwrites.
        const syncs = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`UPDATE rooms SET section_id = ${sectionId}, position = ${position} WHERE id = ${roomId}`
              if (room.sectionId === sectionId) return [] as Array<RoomSync>
              const sync = yield* permissions.syncRoom(roomId)
              yield* groupEvents.purgeInbox([sync])
              return [sync]
            }),
          )
          .pipe(Effect.orDie)
        yield* publishGroup(room.groupId as GroupId)
        yield* groupEvents.afterSync(room.groupId as GroupId, syncs)
        return toRoom({ ...room, sectionId, position })
      })

      const deleteRoom = Effect.fn("GroupService.deleteRoom")(function* (me: PersonId, roomId: RoomId) {
        const room = yield* roomGroup(roomId)
        const groupId = room.groupId as GroupId
        yield* permissions.require(inGroup(groupId), me, "ManageRooms")
        const deleted = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // Serializes with createRoom and other deletes, so two deletes can't remove the last two rooms.
              yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`
              const [{ n }] = (yield* sql<{ n: number }>`
                SELECT count(*)::int AS n FROM rooms WHERE group_id = ${groupId}`) as [{ n: number }]
              const gone = yield* sql`DELETE FROM rooms WHERE id = ${roomId} RETURNING id`
              if (gone.length === 0) return false
              if (n <= 1) return yield* new Invalid({ message: "A Group needs at least one room" })
              yield* sql`DELETE FROM group_overwrites WHERE scope_kind = 'room' AND scope_id = ${roomId}`
              yield* eraseConversation(room.conversationId)
              return true
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die), Effect.provideService(SqlClient.SqlClient, sql))
        if (!deleted) return yield* new NotFound({ what: "room", id: roomId })
        yield* publishChange(groupId)
      })

      const createInvite = Effect.fn("GroupService.createInvite")(function* (
        me: PersonId,
        groupId: GroupId,
        expiresInMs: number,
        maxUses: number | null,
      ) {
        yield* permissions.require(inGroup(groupId), me, "CreateInvites")
        const t = yield* now
        const code = inviteCode()
        yield* sql`INSERT INTO invites (code, group_id, created_by, expires_at, max_uses) VALUES (${code}, ${groupId}, ${me}, ${t + expiresInMs}, ${maxUses})`.pipe(
          Effect.orDie,
        )
        return { code, groupId, createdBy: me, expiresAt: t + expiresInMs, maxUses, uses: 0 } satisfies Invite
      })

      const loadInvite = Effect.fnUntraced(function* (code: string) {
        const [inv] = yield* sql<{
          groupId: string
          expiresAt: number
          maxUses: number | null
          uses: number
          stoppedAt: number | null
        }>`
          SELECT group_id, expires_at, max_uses, uses, stopped_at FROM invites
          WHERE code = ${code} AND ${workspace.groupShown(sql`group_id`)}`.pipe(Effect.orDie)
        if (!inv) return yield* new NotFound({ what: "invite", id: code })
        if (inv.stoppedAt !== null) return yield* new Invalid({ message: "This invite was stopped" })
        const t = yield* now
        if (inv.expiresAt <= t) return yield* new Invalid({ message: "This invite has expired" })
        if (inv.maxUses !== null && inv.uses >= inv.maxUses)
          return yield* new Invalid({ message: "This invite has been used up" })
        return inv
      })

      const previewInvite = Effect.fn("GroupService.previewInvite")(function* (code: string) {
        const inv = yield* loadInvite(code)
        const [g] =
          yield* sql<GroupRow>`SELECT ${sql.unsafe(GROUP_COLUMNS)} FROM groups WHERE id = ${inv.groupId}`.pipe(
            Effect.orDie,
          )
        const [{ n }] = (yield* sql<{
          n: number
        }>`SELECT count(*)::int AS n FROM group_members WHERE group_id = ${inv.groupId} AND member_id LIKE 'p\\_%'`.pipe(
          Effect.orDie,
        )) as [{ n: number }]
        return { group: toGroup(g!), memberCount: n, expiresAt: inv.expiresAt } satisfies InvitePreview
      })

      const admit = Effect.fn("GroupService.admit")(
        function* (
          me: PersonId,
          by: { readonly code: string } | { readonly groupId: GroupId; readonly addedBy?: PersonId },
        ) {
          const code = "code" in by ? by.code : null
          const groupId = "code" in by ? ((yield* loadInvite(by.code)).groupId as GroupId) : by.groupId
          const [banned] = yield* sql`SELECT 1 FROM group_bans WHERE group_id = ${groupId} AND member_id = ${me}`
          if (banned) return yield* new Forbidden({ message: "You're banned from this Group" })
          const main = yield* workspace.homeGroupId
          // Only the main Group is a way in.
          if (main !== groupId && !(yield* workspace.hold([me])).has(me)) return yield* notInWorkspace
          const addedBy = "code" in by ? null : (by.addedBy ?? null)
          // Whoever left by themselves comes back by themselves: with a link.
          if (addedBy !== null) {
            const [left] = yield* sql`SELECT 1 FROM group_leavers WHERE group_id = ${groupId} AND person_id = ${me}`
            if (left) return yield* new Forbidden({ message: "They left this Group" })
          }
          const added = yield* joinRows(sql, permissions, groupId, me, "member", addedBy)
          if (!added) return yield* new Conflict({ message: "You are already a member" })
          if (addedBy === null) yield* sql`DELETE FROM group_leavers WHERE group_id = ${groupId} AND person_id = ${me}`
          if (code === null) return added
          // Atomic: of two joins racing for the last use, one gets zero rows and rolls back.
          const t = yield* now
          const used = yield* sql`
            UPDATE invites SET uses = uses + 1
            WHERE code = ${code} AND stopped_at IS NULL AND expires_at > ${t} AND (max_uses IS NULL OR uses < max_uses) RETURNING code`
          if (used.length === 0) return yield* new Invalid({ message: "This invite doesn't work any more" })
          return added
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const announceJoin = Effect.fn("GroupService.announceJoin")(function* (member: GroupMember, by?: PersonId) {
        const me = asPerson(member.memberId)
        const snap = yield* snapshot(member.groupId)
        yield* events.publish(yield* memberPersons(sql, member.groupId), {
          _tag: "MemberChanged",
          member,
          removed: false,
        })
        yield* publishHomeRow(me, member.groupId)
        yield* notices.post(
          member.groupId,
          by === undefined
            ? { type: "joined", member: asMember(me) }
            : { type: "added", actor: asMember(by), member: asMember(me) },
        )
        // Automations waiting on `member-joined` (the scheduler hands them on).
        const [who] = yield* sql<{ name: string }>`SELECT display_name AS name FROM accounts WHERE id = ${me}`.pipe(
          Effect.orDie,
        )
        yield* signalGroupEvent(sql, {
          groupId: member.groupId,
          event: "member-joined",
          roomId: null,
          conversationId: null,
          threadRootId: null,
          reason: `${who?.name ?? "Someone"} joined`,
          payload: who?.name ?? null,
        })
        return snap.group
      })

      const join = Effect.fn("GroupService.join")(function* (me: PersonId, code: string) {
        const member = yield* sql.withTransaction(admit(me, { code })).pipe(Effect.catchTag("SqlError", Effect.die))
        return yield* announceJoin(member)
      })

      const addBot = Effect.fn("GroupService.addBot")(function* (me: PersonId, groupId: GroupId, botId: BotId) {
        const [bot] = yield* sql<{ ownerId: string }>`SELECT owner_id FROM bots WHERE id = ${botId}`.pipe(Effect.orDie)
        if (!bot) return yield* new NotFound({ what: "bot", id: botId })
        if (bot.ownerId !== me) return yield* new Forbidden({ message: "Only the Bot's owner can add it" })
        const member = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* lockBots(sql, me)
              // Under the lock: whoever leaves just now takes their Bots along, and adds none after.
              yield* permissions.require(inGroup(groupId), me, "AddBots")
              yield* requireEverywhere(sql, botId, "Group")
              return yield* joinBotRows(sql, permissions, groupId, botId, me)
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        if (!member) return yield* new Conflict({ message: "This Bot is already in the Group" })
        yield* tellBotJoined(sql, events, notices, me, member)
        return member
      })

      /** In a transaction: the member's rows, and the Bots that go with them. `home`: the "group" Bots that became "me". */
      const takeOut = Effect.fnUntraced(function* (groupId: GroupId, memberId: string, withBots: boolean) {
        yield* dropRows(sql, groupId, memberId)
        const home = yield* sendHome(sql, groupId, memberId)
        const theirs = withBots
          ? yield* sql<{ id: BotId }>`
              SELECT b.id FROM bots b JOIN group_members gm ON gm.member_id = b.id
              WHERE b.owner_id = ${memberId} AND gm.group_id = ${groupId}`
          : []
        const along = dedupe([...home, ...theirs.map((b) => b.id)]).filter((b) => (b as string) !== memberId)
        for (const botId of along) yield* dropRows(sql, groupId, botId)
        return { along, bots: dedupe([...home, ...along]) }
      })

      /** After the commit: the Group's people and the one who left hear of it. */
      const tellGone = Effect.fnUntraced(function* (groupId: GroupId, memberId: string, along: ReadonlyArray<BotId>) {
        const t = yield* now
        const gone = goneMember(groupId, memberId, t)
        const people = yield* memberPersons(sql, groupId)
        yield* events.publish(people, { _tag: "MemberChanged", member: gone, removed: true })
        if (memberId.startsWith("p_")) {
          yield* events.publish([asPerson(memberId)], { _tag: "MemberChanged", member: gone, removed: true })
          yield* events.publish([asPerson(memberId)], { _tag: "HomeRowRemoved", conversationId: null, groupId })
        }
        for (const botId of along) {
          yield* events.publish(people, { _tag: "MemberChanged", member: goneMember(groupId, botId, t), removed: true })
          yield* notices.post(groupId, { type: "left", member: asMember(botId) })
        }
      })

      /**
       * In the transaction that takes a person out of the main Group, before anything else in it: the other Groups they
       * or their Bots are in, deleted and hidden ones too, locked. Nobody can add them to one more: `hold` waits.
       */
      const lockOthers = Effect.fnUntraced(function* (main: GroupId, personId: PersonId) {
        yield* lockGroups(sql, main, [main], "UPDATE")
        yield* sql`SELECT 1 FROM group_members WHERE group_id = ${main} AND member_id = ${personId} FOR UPDATE`
        const rows = yield* sql<{ id: GroupId }>`
          WITH them AS (SELECT ${personId}::text AS id UNION SELECT id FROM bots WHERE owner_id = ${personId})
          SELECT group_id AS id FROM group_members WHERE member_id IN (SELECT id FROM them)
          UNION SELECT deleted_group_id FROM parked_rows WHERE data ->> 'member_id' IN (SELECT id FROM them)
          UNION SELECT home_group_id FROM bots WHERE owner_id = ${personId} AND home_group_id IS NOT NULL
          UNION SELECT id FROM groups WHERE owner_id = ${personId}`
        const ids = rows.map((r) => r.id).filter((id) => id !== main)
        yield* lockGroups(sql, main, ids, "UPDATE")
        return ids
      })

      /**
       * In that transaction: the person leaves this other Group, and its invites stop working. One they owned goes to
       * `nextOwner`; with nobody left it is deleted, and nobody can bring it back. A hidden one is never deleted: with
       * nobody else in it, it stays as it is.
       */
      const leaveOther = Effect.fnUntraced(function* (groupId: GroupId, personId: PersonId) {
        const [was] = yield* sql<{ ownerId: PersonId; deleted: boolean; shown: boolean }>`
          SELECT g.owner_id, EXISTS (SELECT 1 FROM deleted_groups WHERE deleted_group_id = g.id) AS deleted,
                 ${workspace.groupShown(sql`g.id`)} AS shown
          FROM groups g WHERE g.id = ${groupId}`
        // Removed for good just now.
        if (!was) return null
        yield* sql`DELETE FROM invites WHERE group_id = ${groupId}`
        if (!was.shown && !was.deleted && was.ownerId === personId) {
          const others = yield* sql`
            SELECT 1 FROM group_members WHERE group_id = ${groupId} AND member_id LIKE 'p\\_%' AND member_id <> ${personId} LIMIT 1`
          if (others.length === 0) return null
        }
        if (was.deleted) yield* forgetParked(sql, groupId, personId)
        const { along, bots } = yield* takeOut(groupId, personId, true)
        const left = { groupId, shown: was.shown, along, bots, heir: null, syncs: [], deleted: false }
        if (was.deleted || was.ownerId !== personId) return left
        const heir = yield* nextOwner(sql, workspace, groupId)
        if (heir !== null)
          return { ...left, heir, syncs: yield* handOver(sql, permissions, groupEvents, groupId, null, heir) }
        const put = yield* putAway(sql, groupId, yield* now)
        return { ...left, deleted: true, bots: dedupe([...bots, ...(put?.bots ?? [])]) }
      })

      const dropMember = Effect.fnUntraced(
        function* (groupId: GroupId, memberId: string, alsoInTransaction?: Effect.Effect<unknown>) {
          const main = yield* workspace.homeGroupId
          const leavesWorkspace = memberId.startsWith("p_") && main === groupId
          const { here, others } = yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* lockBots(sql, memberId)
              const ids = leavesWorkspace ? yield* lockOthers(groupId, asPerson(memberId)) : []
              // It may have been handed to them since the caller looked. From here on nobody can.
              const [group] = yield* sql<{ ownerId: string }>`
              SELECT owner_id FROM groups WHERE id = ${groupId} FOR UPDATE`
              if (group?.ownerId === memberId) return yield* new Invalid({ message: "The owner can't be removed" })
              // Their Bots would go on reading another Group for them. In the main one a Bot rests while they are out.
              const here = yield* takeOut(groupId, memberId, main !== null && main !== groupId)
              // An invite they made or saw would let them straight back in: only one made from now on does.
              if (leavesWorkspace) yield* sql`DELETE FROM invites WHERE group_id = ${groupId}`
              if (alsoInTransaction) yield* alsoInTransaction
              const others = yield* Effect.forEach(ids, (id) => leaveOther(id, asPerson(memberId)))
              return { here, others: others.filter((o) => o !== null) }
            }),
          )
          if (leavesWorkspace) {
            yield* auth.endSessions(asPerson(memberId))
            yield* connectors.disconnectAll(asPerson(memberId))
          }
          yield* tellGone(groupId, memberId, here.along)
          // Nobody hears of a Group that is hidden or was deleted before.
          for (const o of others.filter((o) => o.shown)) {
            yield* tellGone(o.groupId, memberId, o.along)
            if (o.heir !== null) yield* tellHandOver(groupEvents, o.groupId, null, o.heir, o.syncs)
            if (o.heir !== null || o.deleted) yield* stickers.groupMoved(o.groupId, o.heir === null ? [] : [o.heir])
            if (!o.deleted)
              yield* notices.post(o.groupId, { type: "removed", member: asMember(memberId), banned: false })
          }
          return dedupe([...here.bots, ...others.flatMap((o) => o.bots)])
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      /** Uninterruptible: once the member is gone their sessions end too, even if whoever removed them hangs up. */
      const evict = (...args: Parameters<typeof dropMember>) => Effect.uninterruptible(dropMember(...args))

      const removeMember = Effect.fn("GroupService.removeMember")(function* (
        me: PersonId,
        groupId: GroupId,
        memberId: MemberId,
      ) {
        const held = yield* permissions.require(inGroup(groupId), me, "RemoveMembers")
        // A Bot leaves only for someone who may manage Bots.
        if ((memberId as string).startsWith("b_")) yield* requireFlag(held, "ManageBots")
        const { ownerId } = yield* loadGroup(groupId)
        const [target] =
          yield* sql`SELECT 1 FROM group_members WHERE group_id = ${groupId} AND member_id = ${memberId}`.pipe(
            Effect.orDie,
          )
        if (!target) return yield* new NotFound({ what: "member", id: memberId })
        if (ownerId === (memberId as string)) return yield* new Invalid({ message: "The owner can't be removed" })
        // Above, strictly: an admin can't remove another admin, only the owner can (the owner sits above every role).
        yield* permissions.requireAbove(
          groupId,
          me,
          memberId,
          "You can only remove members whose highest role is below yours",
        )
        const home = yield* evict(groupId, memberId)
        yield* notices.post(groupId, { type: "removed", member: memberId, banned: false, actor: asMember(me) })
        return home
      })

      const leave = Effect.fn("GroupService.leave")(function* (me: PersonId, groupId: GroupId) {
        const { isOwner } = yield* permissions.requireMember(groupId, me)
        if ((yield* workspace.homeGroupId) === groupId)
          return yield* new Forbidden({ message: "Ask an admin to remove you" })
        const ownsIt = new Invalid({ message: "The owner can't leave their Group" })
        if (isOwner) return yield* ownsIt
        const t = yield* now
        const home = yield* dropMember(
          groupId,
          me,
          sql`INSERT INTO group_leavers (group_id, person_id, left_at) VALUES (${groupId}, ${me}, ${t})
              ON CONFLICT DO NOTHING`.pipe(Effect.orDie),
        ).pipe(Effect.mapError(() => ownsIt))
        yield* notices.post(groupId, { type: "left", member: asMember(me) })
        return home
      })

      return GroupService.of({
        create,
        update,
        setPhoto,
        photo,
        get,
        members,
        createSection,
        updateSection,
        deleteSection,
        createRoom,
        updateRoom,
        moveRoom,
        deleteRoom,
        createInvite,
        previewInvite,
        join,
        admit,
        announceJoin,
        createHome,
        addBot,
        removeMember,
        leave,
        evict,
      })
    }),
  )
}
