import {
  NotFound,
  type Forbidden,
  type GroupId,
  type Invite,
  type InviteCursor,
  type InviteEnd,
  type InviteList,
  type PersonId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { PeopleService } from "../people/PeopleService.ts"
import { accountPhotoKey } from "../people/AccountPhotos.ts"
import { GroupPermissions, requireFlag } from "../permissions/GroupPermissions.ts"
import { Privacy } from "../permissions/Privacy.ts"
import { dedupe, now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { photoKey } from "./GroupService.ts"

/** A photo in the PhotoStore; `version` changes with it. */
interface StoredPhoto {
  readonly key: string
  readonly version: number
}

/** An invite link as its page shows it before sign-in. */
export type InvitePage =
  | { readonly why: InviteEnd }
  | {
      readonly why: null
      readonly group: { readonly name: string; readonly photo: StoredPhoto | null; readonly memberCount: number }
      readonly invitedBy: {
        readonly name: string
        readonly avatarColor: string
        readonly photo: StoredPhoto | null
      } | null
      readonly expiresAt: number
    }

/** A Group's invite links after they were made: the list, stopping one, and what someone without an account sees. */
export class GroupInvites extends Context.Service<
  GroupInvites,
  {
    /** Those that still work: every one with ManageGroup, else `me`'s own (needs CreateInvites). */
    list(
      me: PersonId,
      groupId: GroupId,
      after: InviteCursor | null,
      limit: number,
    ): Effect.Effect<InviteList, NotFound | Forbidden>
    /** The same rights. NotFound for a link that isn't in that list for `me`, whatever the reason. */
    stop(me: PersonId, groupId: GroupId, code: string): Effect.Effect<void, NotFound | Forbidden>
    /** For anyone who has the link. A dead one tells nothing but why. */
    page(code: string): Effect.Effect<InvitePage>
  }
>()("@nawah/server/groups/GroupInvites") {
  static readonly layer = Layer.effect(
    GroupInvites,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const permissions = yield* GroupPermissions
      const privacy = yield* Privacy
      const people = yield* PeopleService

      /** The Group's links that work now and that `me` may see and stop. */
      const visible = Effect.fnUntraced(function* (me: PersonId, groupId: GroupId) {
        const held = yield* permissions.forGroup(groupId, me)
        yield* permissions.requireMember(groupId, me)
        const all = held.includes("ManageGroup")
        if (!all) yield* requireFlag(held, "CreateInvites")
        return sql`group_id = ${groupId} AND stopped_at IS NULL AND expires_at > ${yield* now}
          AND (max_uses IS NULL OR uses < max_uses) ${all ? sql`` : sql`AND created_by = ${me}`}`
      })

      const list = Effect.fn("GroupInvites.list")(function* (
        me: PersonId,
        groupId: GroupId,
        after: InviteCursor | null,
        limit: number,
      ) {
        const size = Math.min(limit, 100)
        const rows = yield* sql<Invite>`
          SELECT code, group_id, created_by, expires_at, max_uses, uses FROM invites WHERE ${yield* visible(me, groupId)}
            ${after === null ? sql`` : sql`AND (expires_at, code) < (${after.expiresAt}::float8, ${after.code}::text)`}
          ORDER BY expires_at DESC, code DESC LIMIT ${size + 1}`.pipe(Effect.orDie)
        const invites = rows.slice(0, size)
        const last = invites.at(-1)
        return {
          invites,
          people: yield* people.withStatus(dedupe(invites.map((i) => i.createdBy)), me),
          next: rows.length > size && last ? { expiresAt: last.expiresAt, code: last.code } : null,
        }
      })

      const stop = Effect.fn("GroupInvites.stop")(function* (me: PersonId, groupId: GroupId, code: string) {
        // A join that is using the link right now holds its row: it is in, or finds the link stopped.
        const stopped = yield* sql`
          UPDATE invites SET stopped_at = ${yield* now} WHERE code = ${code} AND ${yield* visible(me, groupId)}
          RETURNING code`.pipe(Effect.orDie)
        if (stopped.length === 0) return yield* new NotFound({ what: "invite", id: code })
      })

      const page = Effect.fn("GroupInvites.page")(function* (code: string) {
        const [row] = yield* sql<{
          groupId: string
          name: string
          photoUpdatedAt: number | null
          memberCount: number
          expiresAt: number
          maxUses: number | null
          uses: number
          stopped: boolean
          createdBy: string
          inviterName: string
          inviterColor: string
          inviterPhotoAt: number | null
          inviterInside: boolean
        }>`
          SELECT g.id AS group_id, g.name, g.photo_updated_at, i.expires_at, i.max_uses, i.uses,
                 (SELECT count(*)::int FROM group_members m WHERE m.group_id = g.id AND m.member_id LIKE 'p\\_%') AS member_count,
                 -- The links of a deleted Group are dead; that it was deleted isn't said.
                 (i.stopped_at IS NOT NULL OR EXISTS (SELECT 1 FROM deleted_groups WHERE deleted_group_id = g.id)) AS stopped,
                 i.created_by, a.display_name AS inviter_name, a.avatar_color AS inviter_color,
                 a.photo_updated_at AS inviter_photo_at,
                 EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.member_id = i.created_by) AS inviter_inside
          FROM invites i JOIN groups g ON g.id = i.group_id JOIN accounts a ON a.id = i.created_by
          WHERE i.code = ${code}`.pipe(Effect.orDie)
        const dead = (why: InviteEnd): InvitePage => ({ why })
        if (!row) return dead("unknown")
        if (row.stopped) return dead("stopped")
        // A Group the workspace hides.
        if (!(yield* workspace.shows(row.groupId))) return dead("unknown")
        if (row.expiresAt <= (yield* now)) return dead("ended")
        if (row.maxUses !== null && row.uses >= row.maxUses) return dead("used-up")
        const showsPhoto = row.inviterPhotoAt !== null && (yield* privacy.isPublic(row.createdBy, "photo"))
        return {
          why: null,
          group: {
            name: row.name,
            photo: row.photoUpdatedAt === null ? null : { key: photoKey(row.groupId), version: row.photoUpdatedAt },
            memberCount: row.memberCount,
          },
          invitedBy: row.inviterInside
            ? {
                name: row.inviterName,
                avatarColor: row.inviterColor,
                photo: showsPhoto ? { key: accountPhotoKey(row.createdBy), version: row.inviterPhotoAt! } : null,
              }
            : null,
          expiresAt: row.expiresAt,
        } satisfies InvitePage
      })

      return GroupInvites.of({ list, stop, page })
    }),
  )
}
