import {
  type Group,
  type GroupId,
  type GroupMember,
  type MemberId,
  type PersonId,
  type Room,
  type RoomId,
  type RoomTag,
  type Section,
  type SectionId,
  type ConversationId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { linksOfGroup } from "../channels/shared.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { GroupPermissions, type RoomSync } from "../permissions/GroupPermissions.ts"
import { asMember, asPerson, dedupe } from "../util.ts"

/**
 * What the Group's people are told when it changes. A room is in a person's copy of the Group only when they are one
 * of its participants (what `ViewRoom` and the overwrites decide), so a private room never reaches anyone else.
 */
export class GroupEvents extends Context.Service<
  GroupEvents,
  {
    /** `GroupChanged` to each person in the Group, each with the rooms they can see. */
    publish(groupId: GroupId): Effect.Effect<Group>
    /** The same for these people only (their rooms moved). */
    publishTo(groupId: GroupId, people: ReadonlyArray<PersonId>): Effect.Effect<void>
    /**
     * After the commit of a change that moved room access: the home row of everyone who gained or lost a room, a
     * `HomeRowRemoved` for each room someone lost (so their app drops what it cached of it), and their Group again.
     */
    afterSync(groupId: GroupId, syncs: ReadonlyArray<RoomSync>): Effect.Effect<void>
    /** `MemberChanged` to the Group's people: the member's roles changed. */
    memberChanged(groupId: GroupId, memberId: MemberId): Effect.Effect<GroupMember>
    /** In the transaction that took people out of rooms: their Inbox items there go too. */
    purgeInbox(syncs: ReadonlyArray<RoomSync>): Effect.Effect<void>
  }
>()("@nawah/server/groups/GroupEvents") {
  static readonly layer = Layer.effect(
    GroupEvents,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const events = yield* LiveEvents
      const permissions = yield* GroupPermissions

      const memberPersons = (groupId: GroupId) =>
        sql<{
          memberId: string
        }>`SELECT member_id FROM group_members WHERE group_id = ${groupId} AND member_id LIKE 'p\\_%'`.pipe(
          Effect.map((rows) => rows.map((r) => asPerson(r.memberId))),
          Effect.orDie,
        )

      const snapshot = Effect.fnUntraced(function* (groupId: GroupId) {
        const [g] = yield* sql<{
          id: string
          name: string
          ownerId: string
          photoUpdatedAt: number | null
          createdAt: number
        }>`SELECT id, name, owner_id, photo_updated_at, created_at FROM groups WHERE id = ${groupId}`
        const sections = yield* sql<{ id: string; groupId: string; name: string; position: number }>`
          SELECT id, group_id, name, position FROM sections WHERE group_id = ${groupId} ORDER BY position`
        const rooms = yield* sql<{
          id: string
          groupId: string
          sectionId: string | null
          conversationId: string
          name: string
          topic: string | null
          icon: string | null
          position: number
          kind: string
          tags: ReadonlyArray<RoomTag>
        }>`SELECT id, group_id, section_id, conversation_id, name, topic, icon, position, kind, tags
           FROM rooms WHERE group_id = ${groupId} ORDER BY position`
        return {
          group: { ...g!, id: g!.id as GroupId, ownerId: g!.ownerId as PersonId } as Group,
          sections: sections.map((s) => ({
            ...s,
            id: s.id as SectionId,
            groupId: s.groupId as GroupId,
          })) as Array<Section>,
          rooms: rooms.map((r) => ({
            ...r,
            id: r.id as RoomId,
            groupId: r.groupId as GroupId,
            sectionId: r.sectionId as SectionId | null,
            conversationId: r.conversationId as ConversationId,
            kind: r.kind,
          })) as Array<Room>,
          channelLinks: yield* linksOfGroup(sql, groupId),
        }
      }, Effect.orDie)

      /** The conversations each person is a participant of, among the Group's rooms. */
      const visibility = (groupId: GroupId, people: ReadonlyArray<PersonId>) =>
        people.length === 0
          ? Effect.succeed(new Map<string, Set<string>>())
          : sql<{ memberId: string; conversationId: string }>`
              SELECT p.member_id, p.conversation_id FROM participants p
              JOIN rooms r ON r.conversation_id = p.conversation_id
              WHERE r.group_id = ${groupId} AND ${sql.in("member_id", people)}`.pipe(
              Effect.map((rows) => {
                const out = new Map<string, Set<string>>()
                for (const r of rows) {
                  const set = out.get(r.memberId) ?? new Set<string>()
                  set.add(r.conversationId)
                  out.set(r.memberId, set)
                }
                return out
              }),
              Effect.orDie,
            )

      const publishTo = Effect.fn("GroupEvents.publishTo")(function* (
        groupId: GroupId,
        people: ReadonlyArray<PersonId>,
      ) {
        const snap = yield* snapshot(groupId)
        const seen = yield* visibility(groupId, people)
        yield* Effect.forEach(
          people,
          (p) =>
            events.publish([p], {
              _tag: "GroupChanged",
              group: snap.group,
              sections: snap.sections,
              rooms: snap.rooms.filter((r) => seen.get(p)?.has(r.conversationId)),
              channelLinks: snap.channelLinks,
            }),
          { discard: true },
        )
      })

      const publish = Effect.fn("GroupEvents.publish")(function* (groupId: GroupId) {
        const people = yield* memberPersons(groupId)
        yield* publishTo(groupId, people)
        return (yield* snapshot(groupId)).group
      })

      const afterSync = Effect.fn("GroupEvents.afterSync")(function* (
        groupId: GroupId,
        syncs: ReadonlyArray<RoomSync>,
      ) {
        if (syncs.length === 0) return
        yield* permissions.announce(syncs)
        const persons = (ids: ReadonlyArray<MemberId>) => ids.filter((m) => m.startsWith("p_")).map(asPerson)
        for (const s of syncs)
          for (const p of persons(s.removed))
            yield* events.publish([p], { _tag: "HomeRowRemoved", conversationId: s.conversationId, groupId: null })
        yield* publishTo(groupId, dedupe(syncs.flatMap((s) => persons([...s.added, ...s.removed]))))
      })

      const memberChanged = Effect.fn("GroupEvents.memberChanged")(function* (groupId: GroupId, memberId: MemberId) {
        const [row] = yield* sql<{ role: string; joinedAt: number; roleIds: ReadonlyArray<string> }>`
          SELECT gm.role, gm.joined_at,
                 COALESCE((SELECT array_agg(mr.role_id ORDER BY mr.role_id) FROM group_member_roles mr
                           WHERE mr.group_id = gm.group_id AND mr.member_id = gm.member_id), '{}') AS role_ids
          FROM group_members gm WHERE gm.group_id = ${groupId} AND gm.member_id = ${memberId}`.pipe(Effect.orDie)
        const member = {
          groupId,
          memberId: asMember(memberId),
          role: row!.role,
          joinedAt: row!.joinedAt,
          roleIds: row!.roleIds,
        } as GroupMember
        yield* events.publish(yield* memberPersons(groupId), { _tag: "MemberChanged", member, removed: false })
        return member
      })

      const purgeInbox = Effect.fn("GroupEvents.purgeInbox")(function* (syncs: ReadonlyArray<RoomSync>) {
        for (const s of syncs) {
          const lost = s.removed.filter((m) => m.startsWith("p_"))
          if (lost.length > 0)
            yield* sql`DELETE FROM inbox_items WHERE conversation_id = ${s.conversationId} AND ${sql.in("person_id", lost)}`.pipe(
              Effect.orDie,
            )
        }
      })

      return GroupEvents.of({ publish, publishTo, afterSync, memberChanged, purgeInbox })
    }),
  )
}
