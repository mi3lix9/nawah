import {
  type Conversation,
  type Invalid,
  NotFound,
  type PersonId,
  type PersonInvitePreview,
  RateLimited,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { slidingLimiter } from "../connections/limiter.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { Privacy } from "../permissions/Privacy.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { PeopleService } from "./PeopleService.ts"

/** Letters and digits nobody mixes up, and none that a chat app would cut off the end of a link. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"
/** 79 bits: the link never expires, so it must not be found by trying. */
const newCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => ALPHABET[b % ALPHABET.length]).join("")

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** My personal invite link: whoever opens it gets a Chat with me, whatever "Who can message me" says. */
export class PersonInvites extends Context.Service<
  PersonInvites,
  {
    /** My link's code, made on first use. */
    code(me: PersonId): Effect.Effect<string>
    /** A new code; the old one is dead. */
    reset(me: PersonId): Effect.Effect<string, RateLimited>
    /** NotFound for a dead code, and just the same when either of us blocked the other (the public card, `PageMetas`, can't tell). */
    preview(me: PersonId, code: string): Effect.Effect<PersonInvitePreview, NotFound | RateLimited>
    /** Opens or starts the Chat. NotFound as `preview`; Invalid for my own link. */
    open(me: PersonId, code: string): Effect.Effect<Conversation, NotFound | Invalid | RateLimited>
  }
>()("@nawah/server/people/PersonInvites") {
  static readonly layer = Layer.effect(
    PersonInvites,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const privacy = yield* Privacy
      const people = yield* PeopleService
      const conversations = yield* ConversationService
      const lookups = slidingLimiter(30, MINUTE)
      const resets = slidingLimiter(10, HOUR)

      const admit = Effect.fnUntraced(function* (limiter: typeof lookups, me: PersonId) {
        const t = yield* now
        if (!limiter.hit(me, t)) return yield* new RateLimited({ retryAfterMs: limiter.wait(me, t) })
      })

      /** Whose link it is. Every way it can fail gives the same answer, so this answer never says that I'm blocked. */
      const ownerOf = Effect.fnUntraced(function* (me: PersonId, code: string) {
        yield* admit(lookups, me)
        const [owner] = yield* sql<{ id: PersonId }>`
          SELECT p.id FROM people p WHERE p.invite_code = ${code} AND ${workspace.isMember(sql`p.id`)}`.pipe(
          Effect.orDie,
        )
        if (!owner || (owner.id !== me && (yield* privacy.isBlocked(me, owner.id))))
          return yield* new NotFound({ what: "invite", id: code })
        return owner.id
      })

      const code = Effect.fn("PersonInvites.code")(function* (me: PersonId) {
        const [row] = yield* sql<{ inviteCode: string }>`
          UPDATE people SET invite_code = COALESCE(invite_code, ${newCode()}) WHERE id = ${me} RETURNING invite_code`
        return row!.inviteCode
      }, Effect.orDie)

      const reset = Effect.fn("PersonInvites.reset")(function* (me: PersonId) {
        yield* admit(resets, me)
        const next = newCode()
        yield* sql`UPDATE people SET invite_code = ${next} WHERE id = ${me}`.pipe(Effect.orDie)
        return next
      })

      const preview = Effect.fn("PersonInvites.preview")(function* (me: PersonId, given: string) {
        const owner = yield* ownerOf(me, given)
        const [shown] = yield* people.withStatus([owner], me)
        if (!shown) return yield* new NotFound({ what: "invite", id: given })
        const { person } = shown
        return {
          personId: person.id,
          displayName: person.displayName,
          avatarColor: person.avatarColor,
          photoUpdatedAt: person.photoUpdatedAt,
          mine: owner === me,
        }
      })

      const open = Effect.fn("PersonInvites.open")(function* (me: PersonId, given: string) {
        const owner = yield* ownerOf(me, given)
        return yield* conversations.openInvitedChat(me, owner).pipe(
          // Blocked since the check above: still the answer of a dead link.
          Effect.catchTag("Forbidden", () => Effect.fail(new NotFound({ what: "invite", id: given }))),
        )
      })

      return PersonInvites.of({ code, reset, preview, open })
    }),
  )
}
