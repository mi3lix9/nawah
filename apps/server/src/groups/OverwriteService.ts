import {
  Forbidden,
  fromBits,
  Invalid,
  NotFound,
  ROOM_PERMISSION_BITS,
  toBits,
  type GroupId,
  type Overwrite,
  type OverwriteScope,
  type OverwriteTarget,
  type PermissionSet,
  type PersonId,
  type RoomId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { GroupPermissions, inGroup, inRoom, type RoomSync } from "../permissions/GroupPermissions.ts"
import { GroupEvents } from "./GroupEvents.ts"

type Failure = NotFound | Forbidden | Invalid

export class OverwriteService extends Context.Service<
  OverwriteService,
  {
    /** The overwrites of a Section or room. Needs `ManageRoles`. */
    get(me: PersonId, scope: OverwriteScope): Effect.Effect<Array<Overwrite>, Failure>
    /** Sets one target's `allow` and `deny` (both empty removes it) and answers the scope's overwrites. */
    set(
      me: PersonId,
      scope: OverwriteScope,
      target: OverwriteTarget,
      allow: PermissionSet,
      deny: PermissionSet,
    ): Effect.Effect<Array<Overwrite>, Failure>
  }
>()("@nawah/server/groups/OverwriteService") {
  static readonly layer = Layer.effect(
    OverwriteService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const permissions = yield* GroupPermissions
      const groupEvents = yield* GroupEvents

      /** The Group the scope is in; NotFound when it doesn't exist. */
      const groupOf = Effect.fnUntraced(function* (scope: OverwriteScope) {
        const [row] =
          scope.kind === "room"
            ? yield* sql<{ groupId: string }>`SELECT group_id FROM rooms WHERE id = ${scope.id}`.pipe(Effect.orDie)
            : yield* sql<{ groupId: string }>`SELECT group_id FROM sections WHERE id = ${scope.id}`.pipe(Effect.orDie)
        if (!row) return yield* new NotFound({ what: scope.kind, id: scope.id })
        return row.groupId as GroupId
      })

      const read = (scope: OverwriteScope) =>
        sql<{ targetKind: string; targetId: string; allow: string; deny: string }>`
          SELECT target_kind, target_id, allow::text AS allow, deny::text AS deny FROM group_overwrites
          WHERE scope_kind = ${scope.kind} AND scope_id = ${scope.id} ORDER BY target_kind, target_id`.pipe(
          Effect.map((rows) =>
            rows.map((r): Overwrite => ({
              scope,
              target: { kind: r.targetKind as "role" | "member", id: r.targetId },
              allow: fromBits(BigInt(r.allow)),
              deny: fromBits(BigInt(r.deny)),
            })),
          ),
          Effect.orDie,
        )

      const get = Effect.fn("OverwriteService.get")(function* (me: PersonId, scope: OverwriteScope) {
        const groupId = yield* groupOf(scope)
        yield* permissions.require(inGroup(groupId), me, "ManageRoles")
        return yield* read(scope)
      })

      const set = Effect.fn("OverwriteService.set")(function* (
        me: PersonId,
        scope: OverwriteScope,
        target: OverwriteTarget,
        allow: PermissionSet,
        deny: PermissionSet,
      ) {
        const groupId = yield* groupOf(scope)
        yield* permissions.require(inGroup(groupId), me, "ManageRoles")
        const allowBits = toBits(allow)
        const denyBits = toBits(deny)
        if ((allowBits | denyBits) & ~ROOM_PERMISSION_BITS)
          return yield* new Invalid({ message: "Only room permissions can be allowed or denied here" })
        if (allowBits & denyBits)
          return yield* new Invalid({ message: "A permission can't be both allowed and denied" })
        // Only what I hold myself, here, may be allowed.
        const mine = toBits(
          scope.kind === "room"
            ? yield* permissions.require(inRoom(scope.id as RoomId), me, "ManageRoles")
            : yield* permissions.forGroup(groupId, me),
        )
        if (allowBits & ~mine)
          return yield* new Forbidden({ message: "You can only allow permissions you hold yourself" })

        if (target.kind === "role") {
          const [role] = yield* sql<{ position: number; everyone: boolean }>`
            SELECT position, everyone FROM group_roles WHERE id = ${target.id} AND group_id = ${groupId}`.pipe(
            Effect.orDie,
          )
          if (!role) return yield* new NotFound({ what: "role", id: target.id })
          const top = yield* permissions.topPosition(groupId, me)
          if (!role.everyone && !(role.position < top))
            return yield* new Forbidden({ message: "You can only change roles below your highest role" })
        } else {
          const [member] =
            yield* sql`SELECT 1 FROM group_members WHERE group_id = ${groupId} AND member_id = ${target.id}`.pipe(
              Effect.orDie,
            )
          if (!member) return yield* new NotFound({ what: "member", id: target.id })
          yield* permissions.requireAbove(
            groupId,
            me,
            target.id,
            "You can only change members whose highest role is below yours",
          )
        }

        const syncs = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              if (allowBits === 0n && denyBits === 0n)
                yield* sql`DELETE FROM group_overwrites
                           WHERE scope_kind = ${scope.kind} AND scope_id = ${scope.id} AND target_kind = ${target.kind} AND target_id = ${target.id}`
              else
                yield* sql`
                  INSERT INTO group_overwrites (group_id, scope_kind, scope_id, target_kind, target_id, allow, deny)
                  VALUES (${groupId}, ${scope.kind}, ${scope.id}, ${target.kind}, ${target.id}, ${allowBits.toString()}::bigint, ${denyBits.toString()}::bigint)
                  ON CONFLICT (scope_kind, scope_id, target_kind, target_id) DO UPDATE SET allow = EXCLUDED.allow, deny = EXCLUDED.deny`
              const rooms =
                scope.kind === "room"
                  ? [{ id: scope.id }]
                  : yield* sql<{ id: string }>`SELECT id FROM rooms WHERE section_id = ${scope.id}`
              const out: Array<RoomSync> = []
              for (const r of rooms) {
                const s = yield* permissions.syncRoom(r.id as RoomId).pipe(Effect.orDie)
                if (s.added.length + s.removed.length > 0) out.push(s)
              }
              yield* groupEvents.purgeInbox(out)
              return out
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* groupEvents.publish(groupId)
        yield* groupEvents.afterSync(groupId, syncs)
        return yield* read(scope)
      })

      return OverwriteService.of({ get, set })
    }),
  )
}
