import { Conflict, Invalid, isReservedHandle, type Person, type PersonId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient, type SqlError } from "effect/sql"
import { LiveEvents } from "../events/LiveEvents.ts"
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
    update(me: PersonId, displayName: string, handle?: string): Effect.Effect<Person, Conflict | Invalid>
  }
>()("@nawah/server/people/ProfileService") {
  static readonly layer = Layer.effect(
    ProfileService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const people = yield* PeopleService
      const events = yield* LiveEvents

      const update = Effect.fn("ProfileService.update")(function* (me: PersonId, displayName: string, handle?: string) {
        if (handle !== undefined && !HANDLE.test(handle))
          return yield* new Invalid({ message: "A handle is 3–30 of a–z, 0–9 and _" })
        const taken = handle
          ? yield* sql`SELECT 1 FROM accounts WHERE handle = ${handle} AND id <> ${me}`.pipe(Effect.orDie)
          : []
        if (taken.length > 0 || (handle !== undefined && isReservedHandle(handle)))
          return yield* new Conflict({ message: "That handle is taken" })
        yield* sql`
          UPDATE accounts SET display_name = ${displayName}, handle = COALESCE(${handle ?? null}, handle)
          WHERE id = ${me} AND kind = 'person'`.pipe(
          // A racing sign-up, Bot create or rename took it after the check: the accounts unique index decides.
          Effect.catchTag("SqlError", handleTaken),
        )
        const person = yield* people.get(me).pipe(Effect.orDie)
        yield* events.publish(yield* people.audience(me), { _tag: "PersonChanged", person })
        return person
      })

      return ProfileService.of({ update })
    }),
  )
}
