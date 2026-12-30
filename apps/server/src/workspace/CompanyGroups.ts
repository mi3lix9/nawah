import {
  Forbidden,
  NotFound,
  type BotId,
  type CompanyGroup,
  type Group,
  type GroupId,
  type Person,
  type PersonId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { GroupDeletion } from "../groups/GroupDeletion.ts"
import { RoleService } from "../groups/RoleService.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { Workspace } from "./Workspace.ts"

/**
 * A workspace's other Groups for its admins, who needn't be in them (specs/workspace-groups/SPEC.md §2): names, people
 * and owners, never what is said there, its rooms or its invites. Everything here is Forbidden for anyone else, on an
 * open server and for the main Group; NotFound for a Group that is deleted or hidden.
 */
export class CompanyGroups extends Context.Service<
  CompanyGroups,
  {
    /** By name; empty while the workspace shows only its main Group. */
    list(me: PersonId): Effect.Effect<Array<CompanyGroup>, Forbidden>
    /** By name. Those in the company: the ones `setOwner` takes. */
    people(me: PersonId, groupId: GroupId): Effect.Effect<Array<Person>, NotFound | Forbidden>
    setOwner(me: PersonId, groupId: GroupId, personId: PersonId): Effect.Effect<CompanyGroup, NotFound | Forbidden>
    /** Answers who was in it and the Bots to `settleBots`. Its owner can bring it back. */
    remove(
      me: PersonId,
      groupId: GroupId,
    ): Effect.Effect<{ people: ReadonlyArray<PersonId>; bots: ReadonlyArray<BotId> }, NotFound | Forbidden>
  }
>()("@nawah/server/workspace/CompanyGroups") {
  static readonly layer = Layer.effect(
    CompanyGroups,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const people = yield* PeopleService
      const roles = yield* RoleService
      const deletion = yield* GroupDeletion

      /** Answers the main Group. A Bot may hold Administrator there; this is for people. */
      const requireAdmin = Effect.fnUntraced(function* (me: PersonId) {
        const main = yield* workspace.homeGroupId
        if (main === null || !me.startsWith("p_") || !(yield* workspace.isAdmin(me)))
          return yield* new Forbidden({ message: "Only the company's admins can do this" })
        return main
      })

      const load = Effect.fnUntraced(function* (me: PersonId, main: GroupId, groupId: GroupId | null) {
        const rows = yield* sql<Group & { people: number }>`
          SELECT g.id, g.name, g.owner_id, g.photo_updated_at, g.created_at,
                 (SELECT count(*)::int FROM group_members m WHERE m.group_id = g.id AND m.member_id LIKE 'p\\_%'
                    AND ${workspace.isMember(sql`m.member_id`)}) AS people
          FROM groups g WHERE g.id <> ${main} AND ${workspace.groupShown(sql`g.id`)}
            AND (${groupId}::text IS NULL OR g.id = ${groupId})
          ORDER BY lower(g.name), g.id`.pipe(Effect.orDie)
        const owners = new Map(
          (yield* people.withStatus(
            rows.map((r) => r.ownerId),
            me,
          )).map(({ person }) => [person.id, person]),
        )
        return rows.map(({ people, ...group }): CompanyGroup => ({ group, owner: owners.get(group.ownerId)!, people }))
      })

      /** One of the other Groups, for an admin. */
      const requireOther = Effect.fnUntraced(function* (me: PersonId, groupId: GroupId) {
        const main = yield* requireAdmin(me)
        if (groupId === main) return yield* new Forbidden({ message: "Everyone in the company is in this Group" })
        const [found] = yield* load(me, main, groupId)
        if (!found) return yield* new NotFound({ what: "group", id: groupId })
        return found
      })

      const list = Effect.fn("CompanyGroups.list")(function* (me: PersonId) {
        return yield* load(me, yield* requireAdmin(me), null)
      })

      const peopleOf = Effect.fn("CompanyGroups.people")(function* (me: PersonId, groupId: GroupId) {
        yield* requireOther(me, groupId)
        const rows = yield* sql<{ id: PersonId }>`
          SELECT a.id FROM group_members m JOIN accounts a ON a.id = m.member_id
          WHERE m.group_id = ${groupId} AND a.kind = 'person' AND ${workspace.isMember(sql`a.id`)}
          ORDER BY lower(a.display_name), a.id`.pipe(Effect.orDie)
        const found = yield* people.withStatus(
          rows.map((r) => r.id),
          me,
        )
        return found.map(({ person }) => person)
      })

      const setOwner = Effect.fn("CompanyGroups.setOwner")(function* (
        me: PersonId,
        groupId: GroupId,
        personId: PersonId,
      ) {
        yield* requireOther(me, groupId)
        yield* roles.setOwner(groupId, personId)
        return yield* requireOther(me, groupId)
      })

      const remove = Effect.fn("CompanyGroups.remove")(function* (me: PersonId, groupId: GroupId) {
        yield* requireOther(me, groupId)
        return yield* deletion.removeAny(groupId)
      })

      return CompanyGroups.of({ list, people: peopleOf, setOwner, remove })
    }),
  )
}
