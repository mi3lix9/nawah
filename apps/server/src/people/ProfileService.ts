import type { Person, PersonId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { LiveEvents } from "../events/LiveEvents.ts"
import { PeopleService } from "./PeopleService.ts"

/** My own name. Each change (and each photo change, see AccountPhotos) is pushed (`PersonChanged`) to me and everyone who shares a conversation with me. */
export class ProfileService extends Context.Service<
  ProfileService,
  {
    update(me: PersonId, displayName: string): Effect.Effect<Person>
  }
>()("@nawah/server/people/ProfileService") {
  static readonly layer = Layer.effect(
    ProfileService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const people = yield* PeopleService
      const events = yield* LiveEvents

      const update = Effect.fn("ProfileService.update")(function* (me: PersonId, displayName: string) {
        yield* sql`UPDATE accounts SET display_name = ${displayName} WHERE id = ${me} AND kind = 'person'`.pipe(
          Effect.orDie,
        )
        const person = yield* people.get(me).pipe(Effect.orDie)
        yield* events.publish(yield* people.audience(me), { _tag: "PersonChanged", person })
        return person
      })

      return ProfileService.of({ update })
    }),
  )
}
