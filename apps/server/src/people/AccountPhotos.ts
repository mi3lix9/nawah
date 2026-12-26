import {
  Forbidden,
  NotFound,
  isBotMember,
  type Bot,
  type BotId,
  type Invalid,
  type MemberId,
  type Person,
  type PersonId,
  type Photo,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { BotService } from "../bots/BotService.ts"
import { Privacy } from "../permissions/Privacy.ts"
import { PhotoStore, photoBytes, storedPhoto } from "../groups/PhotoStore.ts"
import { now } from "../util.ts"
import { PeopleService } from "./PeopleService.ts"

/** Where an account's photo is in the PhotoStore. */
export const accountPhotoKey = (id: string) => `accounts/${id}`

/** Photos of people and Bots: the image is in the PhotoStore, `accounts.photo_updated_at` is its cache key. */
export class AccountPhotos extends Context.Service<
  AccountPhotos,
  {
    /** Pushes PersonChanged to me and everyone who shares a conversation with me. */
    setMine(me: PersonId, photo: Photo | null): Effect.Effect<Person, Invalid | NotFound>
    setBot(me: PersonId, botId: BotId, photo: Photo | null): Effect.Effect<Bot, Invalid | NotFound | Forbidden>
    /** A person's: anyone their "Who can see my photo" lets in. A Bot's: its owner and people who share a conversation with it. */
    photo(me: PersonId, memberId: MemberId): Effect.Effect<Photo, NotFound | Forbidden>
  }
>()("@nawah/server/people/AccountPhotos") {
  static readonly layer = Layer.effect(
    AccountPhotos,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const store = yield* PhotoStore
      const people = yield* PeopleService
      const bots = yield* BotService
      const privacy = yield* Privacy

      const key = accountPhotoKey

      const write = Effect.fn("AccountPhotos.write")(function* (id: string, photo: Photo | null) {
        if (photo === null) {
          yield* store.remove(key(id))
          yield* sql`UPDATE accounts SET photo_updated_at = NULL WHERE id = ${id}`.pipe(Effect.orDie)
          return
        }
        const bytes = yield* photoBytes(store, photo, "Photos need a bucket (S3_*)")
        yield* store.put(key(id), bytes)
        const t = yield* now
        // Strictly increasing, since clients cache the photo by this value.
        yield* sql`UPDATE accounts SET photo_updated_at = GREATEST(COALESCE(photo_updated_at, 0) + 1, ${t}) WHERE id = ${id}`.pipe(
          Effect.orDie,
        )
      })

      const setMine = Effect.fn("AccountPhotos.setMine")(function* (me: PersonId, photo: Photo | null) {
        yield* write(me, photo)
        return yield* people.announceChange(me)
      })

      const setBot = Effect.fn("AccountPhotos.setBot")(function* (me: PersonId, botId: BotId, photo: Photo | null) {
        yield* bots.requireOwner(me, botId)
        yield* write(botId, photo)
        // The avatar is shown over the photo, so a new photo takes its place.
        if (photo !== null) yield* sql`UPDATE bots SET avatar = NULL WHERE id = ${botId}`.pipe(Effect.orDie)
        return yield* bots.announce(botId)
      })

      const photo = Effect.fn("AccountPhotos.photo")(function* (me: PersonId, memberId: MemberId) {
        const [row] = yield* sql<{
          photoUpdatedAt: number | null
        }>`SELECT photo_updated_at FROM accounts WHERE id = ${memberId}`.pipe(Effect.orDie)
        if (!row) return yield* new NotFound({ what: "account", id: memberId })
        if (!isBotMember(memberId) && (memberId as string) !== me && !(yield* privacy.canSee(me, memberId, "photo")))
          return yield* new Forbidden({ message: "You can't see this photo" })
        if (isBotMember(memberId) && !(yield* bots.audience(memberId as string as BotId)).includes(me)) {
          // A guest-capable Bot is public, and its past guest answers keep their photo after access is turned off.
          const [seen] = yield* sql`
            SELECT 1 FROM bots b WHERE b.id = ${memberId} AND (b.guest_access <> 'off' OR EXISTS (
              SELECT 1 FROM bot_turns t JOIN participants p ON p.conversation_id = t.conversation_id
              WHERE t.bot_id = b.id AND t.guest AND p.member_id = ${me}))`.pipe(Effect.orDie)
          if (!seen) return yield* new Forbidden({ message: "You can't see this Bot" })
        }
        const found = row.photoUpdatedAt === null ? null : yield* storedPhoto(store, key(memberId))
        if (!found) return yield* new NotFound({ what: "photo", id: memberId })
        return found
      })

      return AccountPhotos.of({ setMine, setBot, photo })
    }),
  )
}
