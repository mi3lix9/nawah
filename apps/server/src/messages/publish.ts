import type { Message, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import type { LiveEvents } from "../events/LiveEvents.ts"
import { audienceOf, channelOfConversation, topicOfMessage } from "../channels/shared.ts"
import { mineOf } from "./content.ts"
import { perViewer } from "./hides.ts"
import { loadMessages, MESSAGE_COLUMNS, NON_ADMIN_VIEWER, type MessageRow } from "./rows.ts"

/**
 * Tells `persons` a message changed; whoever deleted it for themselves hears nothing. A poll message goes out once per
 * person, each with their own `mine` (the message itself has none: it is read without a viewer); every other message
 * goes out once.
 */
export const publishMessage = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  events: LiveEvents["Service"],
  persons: ReadonlyArray<PersonId>,
  message: Message,
) {
  const groups = yield* perViewer(sql, persons, message).pipe(Effect.orDie)
  const content = message.content
  if (content?._tag !== "poll") {
    for (const g of groups) yield* events.publish(g.persons, { _tag: "MessageUpserted", message: g.message })
    return
  }
  const votes = yield* sql<{ optionId: string; memberId: string }>`
    SELECT option_id, member_id FROM poll_votes WHERE message_id = ${message.id}`.pipe(Effect.orDie)
  for (const g of groups)
    for (const person of g.persons)
      yield* events.publish([person], {
        _tag: "MessageUpserted",
        message: { ...g.message, content: { ...content, mine: mineOf(content.poll, votes, person) } },
      })
})

/**
 * Tells a conversation's people a message changed. A channel's message goes to its audience (subscribers, members of
 * linked Groups, within the topics their link shows), each as they may read it: an unsigned post hides its author
 * from everyone but the channel's admins. Anywhere else it goes to `participants`.
 */
export const publishInConversation = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  events: LiveEvents["Service"],
  conversationId: string,
  participants: Effect.Effect<ReadonlyArray<PersonId>>,
  message: Message,
  /** Not told: a report hid or showed something of theirs, and they are not to know (reports/ItemVisibility.ts). */
  except: string | null = null,
) {
  const channelId = yield* channelOfConversation(sql, conversationId).pipe(Effect.orDie)
  if (channelId === null)
    return yield* publishMessage(
      sql,
      events,
      (yield* participants).filter((p) => p !== except),
      message,
    )
  const audience = yield* audienceOf(sql, channelId).pipe(Effect.orDie)
  const topic = yield* topicOfMessage(sql, message).pipe(Effect.orDie)
  const eligible = audience.people.filter(
    (p) => p.person !== except && (p.topics === null || (topic !== null && p.topics.includes(topic))),
  )
  const [row] =
    yield* sql<MessageRow>`SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.id = ${message.id}`.pipe(
      Effect.orDie,
    )
  if (!row) return
  const [real] = yield* loadMessages(sql, [row], null).pipe(Effect.orDie)
  const [masked] = yield* loadMessages(sql, [row], NON_ADMIN_VIEWER).pipe(Effect.orDie)
  const admins = eligible.filter((p) => audience.admins.has(p.person)).map((p) => p.person)
  const others = eligible.filter((p) => !audience.admins.has(p.person)).map((p) => p.person)
  yield* publishMessage(sql, events, admins, real!)
  yield* publishMessage(sql, events, others, masked!)
})
