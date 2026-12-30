import { type AgainstRules, Conflict, Invalid, isReservedHandle, type Person, type PersonId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient, type SqlError } from "effect/sql"
import { WordFilter } from "../safety/WordFilter.ts"
import { PeopleService } from "./PeopleService.ts"

const HANDLE = /^[a-z0-9_]{3,30}$/

/** Only a unique violation means "taken"; a lost connection or a timeout is not the person's doing. */
export const handleTaken = (e: SqlError.SqlError) =>
  e.reason._tag === "UniqueViolation" ? Effect.fail(new Conflict({ message: "That handle is taken" })) : Effect.die(e)

/** My own name and @handle. Each change (and each photo change, see AccountPhotos) is pushed (`PersonChanged`) to me and everyone who shares a conversation with me. */
export class ProfileService extends Context.Service<
  ProfileService,
  {
    /** `handle` omitted keeps it. A handle is unique across people and Bots: Conflict when another account has it. */
    update(me: PersonId, displayName: string, handle?: string): Effect.Effect<Person, Conflict | Invalid | AgainstRules>
  }
>()("@nawah/server/people/ProfileService") {
  static readonly layer = Layer.effect(
    ProfileService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const people = yield* PeopleService
      const filter = yield* WordFilter

      const update = Effect.fn("ProfileService.update")(function* (me: PersonId, displayName: string, handle?: string) {
        if (handle !== undefined && !HANDLE.test(handle))
          return yield* new Invalid({ message: "A handle is 3–30 of a–z, 0–9 and _" })
        // Only what changes: a name from before a word was banned doesn't stop a new handle.
        const [was] = yield* sql<{ displayName: string; handle: string }>`
          SELECT display_name, handle FROM accounts WHERE id = ${me}`.pipe(Effect.orDie)
        yield* filter.check([displayName, handle].filter((x) => x !== was?.displayName && x !== was?.handle))
        const taken = handle
          ? yield* sql`
              SELECT 1 FROM accounts WHERE handle = ${handle} AND id <> ${me}
              UNION ALL SELECT 1 FROM channels WHERE handle = ${handle}`.pipe(Effect.orDie)
          : []
        // Someone who has a reserved one from before keeps it, also when they save their profile.
        const reserved =
          handle !== undefined &&
          isReservedHandle(handle) &&
          (yield* sql`SELECT 1 FROM accounts WHERE id = ${me} AND handle = ${handle}`.pipe(Effect.orDie)).length === 0
        if (taken.length > 0 || reserved) return yield* new Conflict({ message: "That handle is taken" })
        yield* sql`
          UPDATE accounts SET display_name = ${displayName}, handle = COALESCE(${handle ?? null}, handle)
          WHERE id = ${me} AND kind = 'person'`.pipe(
          // A racing sign-up, Bot create or rename took it after the check: the accounts unique index decides.
          Effect.catchTag("SqlError", handleTaken),
        )
        return yield* people.announceChange(me).pipe(Effect.orDie)
      })

      return ProfileService.of({ update })
    }),
  )
}
