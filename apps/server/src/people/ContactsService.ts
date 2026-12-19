import { Invalid, MAX_CONTACTS, NotFound, type PersonId, type PersonWithStatus } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { likeEscape, now } from "../util.ts"
import { PeopleService } from "./PeopleService.ts"

/**
 * My Contacts (SPEC permissions §B): one-way, with my own name for each. Adding someone doesn't tell them and doesn't
 * add me to theirs; it only matters to the rules that say "My contacts" (and to how I see their name).
 */
export class ContactsService extends Context.Service<
  ContactsService,
  {
    /** By the name I see them under, `query` narrowing by that name or the handle; each with `person.contact` set. */
    list(me: PersonId, query: string | undefined, offset: number, limit: number): Effect.Effect<Array<PersonWithStatus>>
    /** Again is fine: a given `name` replaces the old one, a missing one keeps it, null clears it. */
    add(
      me: PersonId,
      personId: PersonId,
      name: string | null | undefined,
    ): Effect.Effect<PersonWithStatus, Invalid | NotFound>
    remove(me: PersonId, personId: PersonId): Effect.Effect<void>
    rename(me: PersonId, personId: PersonId, name: string | null): Effect.Effect<PersonWithStatus, NotFound>
  }
>()("@nawah/server/people/ContactsService") {
  static readonly layer = Layer.effect(
    ContactsService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const people = yield* PeopleService

      const view = Effect.fnUntraced(function* (me: PersonId, personId: PersonId) {
        const [p] = yield* people.withStatus([personId], me)
        return p!
      })

      const list = Effect.fn("ContactsService.list")(function* (
        me: PersonId,
        query: string | undefined,
        offset: number,
        limit: number,
      ) {
        const q = query?.trim().toLowerCase()
        const rows = yield* sql<{ id: string }>`
          SELECT c.contact_id AS id FROM contacts c JOIN accounts a ON a.id = c.contact_id
          WHERE c.person_id = ${me}
            ${q ? sql`AND (lower(COALESCE(c.name, a.display_name)) LIKE ${`%${likeEscape(q)}%`} OR a.handle LIKE ${`${likeEscape(q.replace(/^@/, ""))}%`})` : sql``}
          ORDER BY lower(COALESCE(c.name, a.display_name)), c.contact_id OFFSET ${offset} LIMIT ${limit}`
        return yield* people.withStatus(
          rows.map((r) => r.id as PersonId),
          me,
        )
      }, Effect.orDie)

      const add = Effect.fn("ContactsService.add")(function* (
        me: PersonId,
        personId: PersonId,
        name: string | null | undefined,
      ) {
        if (me === personId) return yield* new Invalid({ message: "You can't add yourself to your Contacts" })
        // Someone who blocked me is not found, so a block can't be probed for.
        const [found] = yield* sql<{ id: string }>`
          SELECT id FROM people WHERE id = ${personId}
            AND NOT EXISTS (SELECT 1 FROM blocks WHERE person_id = ${personId} AND blocked_id = ${me})`.pipe(
          Effect.orDie,
        )
        if (!found) return yield* new NotFound({ what: "person", id: personId })
        const [count] = yield* sql<{ n: number }>`
          SELECT count(*)::int AS n FROM contacts WHERE person_id = ${me} AND contact_id <> ${personId}`.pipe(
          Effect.orDie,
        )
        if ((count?.n ?? 0) >= MAX_CONTACTS)
          return yield* new Invalid({ message: `You can have ${MAX_CONTACTS} Contacts at most` })
        const t = yield* now
        yield* sql`
          INSERT INTO contacts (person_id, contact_id, name, created_at) VALUES (${me}, ${personId}, ${name ?? null}, ${t})
          ON CONFLICT (person_id, contact_id) DO UPDATE
            SET name = CASE WHEN ${name !== undefined} THEN EXCLUDED.name ELSE contacts.name END`.pipe(Effect.orDie)
        // Being in my Contacts can change what they may see of me ("My contacts" rules).
        yield* people.pushViews(me, [personId])
        return yield* view(me, personId)
      })

      const remove = Effect.fn("ContactsService.remove")(function* (me: PersonId, personId: PersonId) {
        const gone =
          yield* sql`DELETE FROM contacts WHERE person_id = ${me} AND contact_id = ${personId} RETURNING 1`.pipe(
            Effect.orDie,
          )
        if (gone.length > 0) yield* people.pushViews(me, [personId])
      })

      const rename = Effect.fn("ContactsService.rename")(function* (
        me: PersonId,
        personId: PersonId,
        name: string | null,
      ) {
        const done = yield* sql`
          UPDATE contacts SET name = ${name} WHERE person_id = ${me} AND contact_id = ${personId} RETURNING 1`.pipe(
          Effect.orDie,
        )
        if (done.length === 0) return yield* new NotFound({ what: "contact", id: personId })
        return yield* view(me, personId)
      })

      return ContactsService.of({ list, add, remove, rename })
    }),
  )
}
