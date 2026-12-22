import {
  Forbidden,
  Invalid,
  NotFound,
  type BotId,
  type GroupBan,
  type GroupId,
  type MemberId,
  type PersonId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
import { asMember, now } from "../util.ts"
import { GroupNotices } from "./GroupNotices.ts"
import { GroupService } from "./GroupService.ts"

export class BanService extends Context.Service<
  BanService,
  {
    /** Removes the member (people or a Bot) and refuses their return. Needs `BanMembers` and a higher top role than theirs. Answers what `GroupService.evict` does. */
    ban(
      me: PersonId,
      groupId: GroupId,
      memberId: MemberId | PersonId,
      reason: string | null,
    ): Effect.Effect<ReadonlyArray<BotId>, NotFound | Forbidden | Invalid>
    unban(me: PersonId, groupId: GroupId, memberId: MemberId | PersonId): Effect.Effect<void, NotFound | Forbidden>
    /** Newest first; `before` is the last `createdAt` of the previous page. */
    list(
      me: PersonId,
      groupId: GroupId,
      before: number | null,
      limit: number,
    ): Effect.Effect<Array<GroupBan>, NotFound | Forbidden>
  }
>()("@nawah/server/groups/BanService") {
  static readonly layer = Layer.effect(
    BanService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const permissions = yield* GroupPermissions
      const groups = yield* GroupService
      const notices = yield* GroupNotices

      const ban = Effect.fn("BanService.ban")(function* (
        me: PersonId,
        groupId: GroupId,
        memberId: MemberId | PersonId,
        reason: string | null,
      ) {
        yield* permissions.require(inGroup(groupId), me, "BanMembers")
        if (memberId === (me as string)) return yield* new Invalid({ message: "You can't ban yourself" })
        const [target] = yield* sql<{ ownerId: string; isMember: boolean }>`
          SELECT g.owner_id, EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.member_id = ${memberId}) AS is_member
          FROM groups g WHERE g.id = ${groupId}`.pipe(Effect.orDie)
        if (!target?.isMember) return yield* new NotFound({ what: "member", id: memberId })
        if (target.ownerId === (memberId as string)) return yield* new Invalid({ message: "The owner can't be banned" })
        yield* permissions.requireAbove(
          groupId,
          me,
          memberId,
          "You can only ban members whose highest role is below yours",
        )
        const t = yield* now
        const home = yield* groups.evict(
          groupId,
          memberId,
          sql`INSERT INTO group_bans (group_id, member_id, by, reason, created_at)
              VALUES (${groupId}, ${memberId}, ${me}, ${reason}, ${t}) ON CONFLICT DO NOTHING`.pipe(Effect.orDie),
        )
        yield* notices.post(groupId, { type: "removed", member: asMember(memberId), banned: true, actor: asMember(me) })
        return home
      })

      const unban = Effect.fn("BanService.unban")(function* (
        me: PersonId,
        groupId: GroupId,
        memberId: MemberId | PersonId,
      ) {
        yield* permissions.require(inGroup(groupId), me, "BanMembers")
        const gone =
          yield* sql`DELETE FROM group_bans WHERE group_id = ${groupId} AND member_id = ${memberId} RETURNING member_id`.pipe(
            Effect.orDie,
          )
        if (gone.length === 0) return yield* new NotFound({ what: "ban", id: memberId })
      })

      const list = Effect.fn("BanService.list")(function* (
        me: PersonId,
        groupId: GroupId,
        before: number | null,
        limit: number,
      ) {
        yield* permissions.require(inGroup(groupId), me, "BanMembers")
        const rows = yield* sql<{ memberId: string; by: string; reason: string | null; createdAt: number }>`
          SELECT member_id, by, reason, created_at FROM group_bans
          WHERE group_id = ${groupId} AND (${before}::float8 IS NULL OR created_at < ${before})
          ORDER BY created_at DESC, member_id LIMIT ${Math.min(limit, 100)}`.pipe(Effect.orDie)
        return rows.map((r): GroupBan => ({
          groupId,
          memberId: asMember(r.memberId),
          by: asMember(r.by),
          reason: r.reason,
          createdAt: r.createdAt,
        }))
      })

      return BanService.of({ ban, unban, list })
    }),
  )
}
