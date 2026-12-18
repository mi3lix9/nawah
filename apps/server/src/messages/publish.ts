import type { Message, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import type { LiveEvents } from "../events/LiveEvents.ts"
import { mineOf } from "./content.ts"

/**
 * Tells `persons` a message changed. A poll message goes out once per person, each with their own `mine`
 * (the message itself has none: it is read without a viewer); every other message goes out once.
 */
export const publishMessage = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  events: LiveEvents["Service"],
  persons: ReadonlyArray<PersonId>,
  message: Message,
) {
  const content = message.content
  if (content?._tag !== "poll") return yield* events.publish(persons, { _tag: "MessageUpserted", message })
  const votes = yield* sql<{ optionId: string; memberId: string }>`
    SELECT option_id, member_id FROM poll_votes WHERE message_id = ${message.id}`.pipe(Effect.orDie)
  for (const person of persons)
    yield* events.publish([person], {
      _tag: "MessageUpserted",
      message: { ...message, content: { ...content, mine: mineOf(content.poll, votes, person) } },
    })
})
