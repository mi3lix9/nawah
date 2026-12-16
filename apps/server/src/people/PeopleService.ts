import {
  NotFound,
  type CustomStatus,
  type Person,
  type PersonId,
  type PersonWithStatus,
  type Presence,
  type Status,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { dedupe, likeEscape, now } from "../util.ts"
import { PERSON_COLUMNS, PERSON_FROM, toPerson, type PersonRow } from "./rows.ts"

interface StatusRow {
  readonly personId: string
  readonly presence: string
  readonly dnd: boolean
  readonly custom: CustomStatus | null
}

/** What others see: DND wins over online/away, and a custom status past its `until` is gone. */
export const toStatus = (r: StatusRow, t: number): Status => ({
  personId: r.personId as PersonId,
  presence: (r.dnd && r.presence !== "offline" ? "dnd" : r.presence) as Presence,
  dnd: r.dnd,
  custom: r.custom && !(r.custom.until !== undefined && r.custom.until <= t) ? r.custom : null,
})

export class PeopleService extends Context.Service<
  PeopleService,
  {
    get(id: PersonId): Effect.Effect<Person, NotFound>
    withStatus(ids: ReadonlyArray<PersonId>): Effect.Effect<Array<PersonWithStatus>>
    search(query: string, limit: number): Effect.Effect<Array<PersonWithStatus>>
    /** Everyone who shares a conversation with the person, plus the person: who sees their presence. */
    audience(personId: PersonId): Effect.Effect<Array<PersonId>>
  }
>()("@nawah/server/people/PeopleService") {
  static readonly layer = Layer.effect(
    PeopleService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const withStatus = Effect.fn("PeopleService.withStatus")(function* (ids: ReadonlyArray<PersonId>) {
        if (ids.length === 0) return []
        const unique = dedupe(ids)
        const t = yield* now
        const people =
          yield* sql<PersonRow>`SELECT ${sql.unsafe(PERSON_COLUMNS)} FROM ${sql.unsafe(PERSON_FROM)} WHERE ${sql.in("id", unique)}`
        const statuses =
          yield* sql<StatusRow>`SELECT person_id, presence, dnd, custom FROM person_status WHERE ${sql.in("person_id", unique)}`
        const byId = new Map(statuses.map((s) => [s.personId, s]))
        return people.map((p) => ({
          person: toPerson(p),
          status: toStatus(byId.get(p.id) ?? { personId: p.id, presence: "offline", dnd: false, custom: null }, t),
        }))
      }, Effect.orDie)

      const get = Effect.fn("PeopleService.get")(function* (id: PersonId) {
        const [row] =
          yield* sql<PersonRow>`SELECT ${sql.unsafe(PERSON_COLUMNS)} FROM ${sql.unsafe(PERSON_FROM)} WHERE id = ${id}`.pipe(
            Effect.orDie,
          )
        if (!row) return yield* new NotFound({ what: "person", id })
        return toPerson(row)
      })

      const search = Effect.fn("PeopleService.search")(function* (query: string, limit: number) {
        const q = `${likeEscape(query.trim().toLowerCase())}%`
        const rows = yield* sql<{ id: string }>`
          SELECT id FROM accounts
          WHERE kind = 'person' AND (handle LIKE ${q} OR lower(display_name) LIKE ${q})
          ORDER BY handle LIMIT ${Math.min(limit, 20)}`
        return yield* withStatus(rows.map((r) => r.id as PersonId))
      }, Effect.orDie)

      const audience = Effect.fn("PeopleService.audience")(function* (personId: PersonId) {
        const rows = yield* sql<{ memberId: string }>`
          SELECT DISTINCT p2.member_id FROM participants p1
          JOIN participants p2 ON p2.conversation_id = p1.conversation_id
          WHERE p1.member_id = ${personId} AND p2.member_id LIKE 'p\\_%'`
        return dedupe([personId, ...rows.map((r) => r.memberId as PersonId)])
      }, Effect.orDie)

      return PeopleService.of({ get, withStatus, search, audience })
    }),
  )
}
