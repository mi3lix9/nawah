import type {
  AddedPeople,
  Forbidden,
  GroupId,
  GroupMember,
  GroupRole,
  MemberCursor,
  MemberId,
  MemberPage,
  NotFound,
  PersonId,
  RoleId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
import { Privacy } from "../permissions/Privacy.ts"
import { dedupe, likeEscape } from "../util.ts"
import { GroupService } from "./GroupService.ts"

/** Adding people to a Group that exists, and its members page by page. */
export class GroupPeople extends Context.Service<
  GroupPeople,
  {
    /** Needs CreateInvites. Those who refuse `me`, are banned, left by themselves or don't exist come back in `skipped`, all alike. */
    add(
      me: PersonId,
      groupId: GroupId,
      personIds: ReadonlyArray<PersonId>,
    ): Effect.Effect<AddedPeople, NotFound | Forbidden>
    /** Members only: people and Bots whose name or handle (or my name for a Contact) has `query` in it. */
    page(
      me: PersonId,
      groupId: GroupId,
      query: string,
      after: MemberCursor | null,
      limit: number,
    ): Effect.Effect<MemberPage, NotFound | Forbidden>
  }
>()("@nawah/server/groups/GroupPeople") {
  static readonly layer = Layer.effect(
    GroupPeople,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const permissions = yield* GroupPermissions
      const privacy = yield* Privacy
      const groups = yield* GroupService
      const conversations = yield* ConversationService

      const add = Effect.fn("GroupPeople.add")(function* (
        me: PersonId,
        groupId: GroupId,
        personIds: ReadonlyArray<PersonId>,
      ) {
        yield* permissions.require(inGroup(groupId), me, "CreateInvites")
        const asked = dedupe(personIds)
        if (asked.length === 0) return { added: [], skipped: [] }
        const known = yield* sql<{ id: PersonId; inside: boolean }>`
          SELECT p.id, EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = ${groupId} AND gm.member_id = p.id) AS inside
          FROM people p WHERE ${sql.in("p.id", asked)}`.pipe(Effect.orDie)
        const inside = new Set(known.filter((p) => p.inside).map((p) => p.id))
        const exists = new Set(known.map((p) => p.id))
        const allowed = yield* privacy.visibleTargets(me, asked, "groupAdds")
        const added: Array<GroupMember> = []
        const skipped: Array<PersonId> = []
        for (const id of asked) {
          if (inside.has(id)) continue
          const member =
            exists.has(id) && allowed.has(id)
              ? yield* sql.withTransaction(groups.admit(id, { groupId, addedBy: me })).pipe(
                  Effect.catchTags({
                    SqlError: Effect.die,
                    // They joined just now.
                    Conflict: () => Effect.succeed("inside" as const),
                    // Banned, or they left by themselves; the other two are about invite links.
                    Forbidden: () => Effect.succeed(null),
                    NotFound: () => Effect.succeed(null),
                    Invalid: () => Effect.succeed(null),
                  }),
                )
              : null
          if (member === "inside") continue
          if (member === null) skipped.push(id)
          else {
            added.push(member)
            yield* groups.announceJoin(member, me)
          }
        }
        return { added, skipped }
      })

      const page = Effect.fn("GroupPeople.page")(function* (
        me: PersonId,
        groupId: GroupId,
        query: string,
        after: MemberCursor | null,
        limit: number,
      ) {
        yield* permissions.requireMember(groupId, me)
        const size = Math.min(limit, 100)
        const wanted = query.trim().replace(/^@/, "")
        const like = `%${likeEscape(wanted)}%`
        const matches =
          wanted === ""
            ? sql`TRUE`
            : sql`(a.handle ILIKE ${like} OR a.display_name ILIKE ${like} OR EXISTS (
                SELECT 1 FROM contacts c WHERE c.person_id = ${me} AND c.contact_id = a.id AND c.name ILIKE ${like}))`
        const from = sql`FROM group_members gm JOIN accounts a ON a.id = gm.member_id
          WHERE gm.group_id = ${groupId} AND ${matches}`
        const [count] = yield* sql<{ n: number }>`SELECT count(*)::int AS n ${from}`.pipe(Effect.orDie)
        const rows = yield* sql<{
          memberId: string
          role: string
          joinedAt: number
          roleIds: ReadonlyArray<string>
        }>`
          SELECT gm.member_id, gm.role, gm.joined_at,
                 COALESCE((SELECT array_agg(mr.role_id ORDER BY mr.role_id) FROM group_member_roles mr
                           WHERE mr.group_id = gm.group_id AND mr.member_id = gm.member_id), '{}') AS role_ids
          ${from} ${after === null ? sql`` : sql`AND (gm.joined_at, gm.member_id) > (${after.joinedAt}::float8, ${after.memberId}::text)`}
          ORDER BY gm.joined_at, gm.member_id LIMIT ${size + 1}`.pipe(Effect.orDie)
        const members = rows.slice(0, size).map((r): GroupMember => ({
          groupId,
          memberId: r.memberId as MemberId,
          role: r.role as GroupRole,
          joinedAt: r.joinedAt,
          roleIds: r.roleIds as ReadonlyArray<RoleId>,
        }))
        const last = members.at(-1)
        return {
          members,
          profiles: yield* conversations.membersOf(
            members.map((m) => m.memberId),
            me,
          ),
          total: count!.n,
          next: rows.length > size && last ? { joinedAt: last.joinedAt, memberId: last.memberId } : null,
        }
      })

      return GroupPeople.of({ add, page })
    }),
  )
}
