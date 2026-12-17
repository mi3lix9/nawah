import { Invalid, MAX_PHOTO_BYTES, NotFound, type GroupPhoto, type Person, type PersonId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { LiveEvents } from "../events/LiveEvents.ts"
import { PhotoStore, photoType } from "../groups/PhotoStore.ts"
import { now } from "../util.ts"
import { PeopleService } from "./PeopleService.ts"

/** My own name and photo. Each change is pushed (`PersonChanged`) to me and everyone who shares a conversation with me. */
export class ProfileService extends Context.Service<
  ProfileService,
  {
    update(me: PersonId, displayName: string): Effect.Effect<Person>
    /** `null` removes the photo. */
    setPhoto(me: PersonId, photo: GroupPhoto | null): Effect.Effect<Person, Invalid>
    photo(personId: PersonId): Effect.Effect<GroupPhoto, NotFound>
  }
>()("@nawah/server/people/ProfileService") {
  static readonly layer = Layer.effect(
    ProfileService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const people = yield* PeopleService
      const events = yield* LiveEvents
      const store = yield* PhotoStore

      const photoKey = (id: PersonId) => `people/${id}`

      const publish = Effect.fn("ProfileService.publish")(function* (me: PersonId) {
        const person = yield* people.get(me).pipe(Effect.orDie)
        yield* events.publish(yield* people.audience(me), { _tag: "PersonChanged", person })
        return person
      })

      const update = Effect.fn("ProfileService.update")(function* (me: PersonId, displayName: string) {
        yield* sql`UPDATE accounts SET display_name = ${displayName} WHERE id = ${me} AND kind = 'person'`.pipe(
          Effect.orDie,
        )
        return yield* publish(me)
      })

      const setPhoto = Effect.fn("ProfileService.setPhoto")(function* (me: PersonId, photo: GroupPhoto | null) {
        if (photo === null) {
          yield* store.remove(photoKey(me))
          yield* sql`UPDATE accounts SET photo_updated_at = NULL WHERE id = ${me}`.pipe(Effect.orDie)
        } else {
          if (!store.enabled) return yield* new Invalid({ message: "Profile photos need a bucket (S3_*)" })
          const bytes = Buffer.from(photo.data, "base64")
          if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES)
            return yield* new Invalid({ message: `A photo is at most ${MAX_PHOTO_BYTES / 1024} KB` })
          // The announced type must match the bytes: the client's word isn't enough.
          if (photoType(bytes) !== photo.contentType)
            return yield* new Invalid({ message: `The photo is not a ${photo.contentType} image` })
          yield* store.put(photoKey(me), bytes)
          const t = yield* now
          // Strictly increasing, since clients cache the photo by this value.
          yield* sql`UPDATE accounts SET photo_updated_at = GREATEST(COALESCE(photo_updated_at, 0) + 1, ${t}) WHERE id = ${me}`.pipe(
            Effect.orDie,
          )
        }
        return yield* publish(me)
      })

      const photo = Effect.fn("ProfileService.photo")(function* (personId: PersonId) {
        const person = yield* people.get(personId)
        const bytes = person.photoUpdatedAt === null ? null : yield* store.get(photoKey(personId))
        const contentType = bytes && photoType(bytes)
        if (!bytes || !contentType) return yield* new NotFound({ what: "photo", id: personId })
        return { contentType, data: Buffer.from(bytes).toString("base64") } satisfies GroupPhoto
      })

      return ProfileService.of({ update, setPhoto, photo })
    }),
  )
}
