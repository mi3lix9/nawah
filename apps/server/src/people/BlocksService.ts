import { Invalid, MAX_BLOCKS, NotFound, type PersonId, type PersonWithStatus } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { now } from "../util.ts"
import { PeopleService } from "./PeopleService.ts"

/**
 * The people I blocked (SPEC permissions §B "Blocking"). The effects live where the thing happens and ask `Privacy`:
 * Chats and sends, adding to a Group, photo, presence and search. This service only keeps the list and tells the
 * blocked person's apps that what they see of me changed.
 */
export class BlocksService extends Context.Service<
  BlocksService,
  {
    /** Newest first. */
    list(me: PersonId, offset: number, limit: number): Effect.Effect<Array<PersonWithStatus>>
    /** Idempotent. */
    add(me: PersonId, personId: PersonId): Effect.Effect<void, Invalid | NotFound>
    remove(me: PersonId, personId: PersonId): Effect.Effect<void>
  }
>()("@nawah/server/people/BlocksService") {
  static readonly layer = Layer.effect(
    BlocksService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const people = yield* PeopleService

      const list = Effect.fn("BlocksService.list")(function* (me: PersonId, offset: number, limit: number) {
        const rows = yield* sql<{ id: string }>`
          SELECT blocked_id AS id FROM blocks WHERE person_id = ${me}
          ORDER BY created_at DESC, blocked_id OFFSET ${offset} LIMIT ${limit}`
        return yield* people.withStatus(
          rows.map((r) => r.id as PersonId),
          me,
        )
      }, Effect.orDie)

      const add = Effect.fn("BlocksService.add")(function* (me: PersonId, personId: PersonId) {
        if (me === personId) return yield* new Invalid({ message: "You can't block yourself" })
        const [found] = yield* sql`SELECT 1 FROM people WHERE id = ${personId}`.pipe(Effect.orDie)
        if (!found) return yield* new NotFound({ what: "person", id: personId })
        const [count] = yield* sql<{ n: number }>`
          SELECT count(*)::int AS n FROM blocks WHERE person_id = ${me} AND blocked_id <> ${personId}`.pipe(
          Effect.orDie,
        )
        if ((count?.n ?? 0) >= MAX_BLOCKS)
          return yield* new Invalid({ message: `You can block ${MAX_BLOCKS} people at most` })
        const t = yield* now
        const added = yield* sql`
          INSERT INTO blocks (person_id, blocked_id, created_at) VALUES (${me}, ${personId}, ${t})
          ON CONFLICT DO NOTHING RETURNING 1`.pipe(Effect.orDie)
        // They now see me as a stranger: no photo, no presence.
        if (added.length > 0) yield* people.pushViews(me, [personId])
      })

      const remove = Effect.fn("BlocksService.remove")(function* (me: PersonId, personId: PersonId) {
        const gone =
          yield* sql`DELETE FROM blocks WHERE person_id = ${me} AND blocked_id = ${personId} RETURNING 1`.pipe(
            Effect.orDie,
          )
        if (gone.length > 0) yield* people.pushViews(me, [personId])
      })

      return BlocksService.of({ list, add, remove })
    }),
  )
}
