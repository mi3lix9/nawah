import {
  Conflict,
  Forbidden,
  NotFound,
  type BotId,
  type BotRequest,
  type BotRequestId,
  type ConversationId,
  type MessageId,
  type PersonId,
  type RequestAnswer,
  type RequestState,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { LiveEvents } from "../events/LiveEvents.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { asMember, newId, now } from "../util.ts"

/** A request stays open this long. */
export const REQUEST_TTL_MS = 24 * 60 * 60 * 1000

interface RequestRow {
  readonly id: string
  readonly botId: string
  readonly personId: string
  readonly personName: string | null
  readonly conversationId: string
  readonly triggerMessageId: string
  readonly state: RequestState
  readonly createdAt: number
  readonly decidedAt: number | null
}

const toRequest = (r: RequestRow): BotRequest => ({
  id: r.id as BotRequestId,
  botId: r.botId as BotId,
  personId: r.personId as PersonId,
  personName: r.personName ?? "",
  conversationId: r.conversationId as ConversationId,
  triggerMessageId: r.triggerMessageId as MessageId,
  state: r.state,
  createdAt: r.createdAt,
  decidedAt: r.decidedAt,
})

/** Where the notice goes: the thread the Bot would have answered in. */
export interface RequestPlace {
  readonly conversationId: ConversationId
  readonly triggerMessageId: MessageId
  readonly threadRootId: MessageId | null
  /** The Bot isn't in the conversation (a guest mention). */
  readonly guest: boolean
}

/**
 * Requests to a Bot's owner to let someone use it (SPEC permissions §C "Requests"): at most one open for each
 * (Bot, person), answered once, expiring after 24 h. Expiry is applied whenever requests are read or answered.
 */
export class BotRequests extends Context.Service<
  BotRequests,
  {
    /**
     * Opens a request for `personId` (the notice under their message, an Inbox item for the owner). Null when one
     * is already open for this (Bot, person): they asked already and wait for the owner.
     */
    open(botId: BotId, personId: PersonId, place: RequestPlace): Effect.Effect<BotRequest | null>
    /** The owner's open requests on every Bot they own, newest first. */
    /** At most 100, newest first; `before` is the last `createdAt` of the previous page. */
    list(me: PersonId, before?: number | null): Effect.Effect<Array<BotRequest>>
    /** Owner only. Conflict when the request was answered already or has expired. */
    answer(
      me: PersonId,
      requestId: BotRequestId,
      answer: RequestAnswer,
    ): Effect.Effect<BotRequest, NotFound | Forbidden | Conflict>
  }
>()("@nawah/server/bots/BotRequests") {
  static readonly layer = Layer.effect(
    BotRequests,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const messages = yield* MessageService
      const inbox = yield* InboxService
      const events = yield* LiveEvents

      const SELECT = sql`
        SELECT r.id, r.bot_id, r.person_id, a.display_name AS person_name, r.conversation_id, r.trigger_message_id,
               r.state, r.created_at, r.decided_at
        FROM bot_requests r LEFT JOIN accounts a ON a.id = r.person_id`

      const noticeOf = (requestId: string) =>
        sql<{ id: string }>`SELECT id FROM messages WHERE kind = 'bot-request' AND ref = ${requestId} LIMIT 1`.pipe(
          Effect.map((r) => r[0]?.id ?? null),
          Effect.orDie,
        )

      /** Closes a request's notice and clears the owner's Inbox item. */
      const settleViews = Effect.fnUntraced(function* (requestId: string, label: string) {
        const messageId = yield* noticeOf(requestId)
        if (messageId) yield* messages.setBody(messageId as MessageId, label, false)
        const t = yield* now
        yield* sql`UPDATE inbox_items SET read_at = ${t} WHERE request_id = ${requestId} AND read_at IS NULL`.pipe(
          Effect.orDie,
        )
      })

      const expireStale = Effect.fnUntraced(function* (botIds?: ReadonlyArray<string>) {
        const t = yield* now
        const rows = yield* sql<{ id: string }>`
          UPDATE bot_requests SET state = 'expired', decided_at = ${t}
          WHERE state = 'open' AND created_at < ${t - REQUEST_TTL_MS}
            AND (${botIds === undefined} OR bot_id IN ${sql.in(botIds ?? [""])})
          RETURNING id`.pipe(Effect.orDie)
        for (const r of rows) yield* settleViews(r.id, "Request expired")
      })

      const open = Effect.fn("BotRequests.open")(function* (botId: BotId, personId: PersonId, place: RequestPlace) {
        yield* expireStale([botId])
        const [bot] = yield* sql<{ ownerId: string; handle: string; ownerName: string }>`
          SELECT b.owner_id, a.handle, o.display_name AS owner_name
          FROM bots b JOIN accounts a ON a.id = b.id JOIN accounts o ON o.id = b.owner_id WHERE b.id = ${botId}`.pipe(
          Effect.orDie,
        )
        if (!bot) return null
        const t = yield* now
        const id = newId("br") as BotRequestId
        const [row] = yield* sql<RequestRow>`
          INSERT INTO bot_requests (id, bot_id, person_id, conversation_id, trigger_message_id, state, created_at)
          VALUES (${id}, ${botId}, ${personId}, ${place.conversationId}, ${place.triggerMessageId}, 'open', ${t})
          ON CONFLICT (bot_id, person_id) WHERE state = 'open' DO NOTHING
          RETURNING id, bot_id, person_id, conversation_id, trigger_message_id, state, created_at, decided_at`.pipe(
          Effect.orDie,
        )
        if (!row) return null
        yield* messages
          .send({
            conversationId: place.conversationId,
            authorId: botId,
            body: `Asked ${bot.ownerName} to use @${bot.handle}`,
            clientId: null,
            threadRootId: place.threadRootId,
            alsoSentToRoom: false,
            kind: "bot-request",
            ref: id,
            guest: place.guest,
          })
          .pipe(Effect.orDie)
        const [asker] = yield* sql<{
          displayName: string
        }>`SELECT display_name FROM accounts WHERE id = ${personId}`.pipe(Effect.orDie)
        const [item] = yield* inbox.create([
          {
            personId: bot.ownerId as PersonId,
            kind: "bot-request",
            actorId: asMember(personId),
            conversationId: place.conversationId,
            requestId: id,
            preview: `${asker?.displayName ?? "Someone"} asks to use @${bot.handle}`.slice(0, 140),
          },
        ])
        if (item) yield* events.publish([bot.ownerId as PersonId], { _tag: "InboxCreated", item })
        return toRequest({ ...row, personName: asker?.displayName ?? null })
      })

      const list = Effect.fn("BotRequests.list")(function* (me: PersonId, before: number | null = null) {
        const mine = yield* sql<{ id: string }>`SELECT id FROM bots WHERE owner_id = ${me}`.pipe(Effect.orDie)
        if (mine.length === 0) return []
        yield* expireStale(mine.map((b) => b.id))
        const rows = yield* sql<RequestRow>`
          ${SELECT} WHERE r.state = 'open' AND r.bot_id IN ${sql.in(mine.map((b) => b.id))}
            AND (${before}::float8 IS NULL OR r.created_at < ${before})
          ORDER BY r.created_at DESC, r.id DESC LIMIT 100`.pipe(Effect.orDie)
        return rows.map(toRequest)
      })

      const answer = Effect.fn("BotRequests.answer")(function* (
        me: PersonId,
        requestId: BotRequestId,
        answer: RequestAnswer,
      ) {
        const [found] = yield* sql<{ botId: string; ownerId: string }>`
          SELECT r.bot_id, b.owner_id FROM bot_requests r JOIN bots b ON b.id = r.bot_id WHERE r.id = ${requestId}`.pipe(
          Effect.orDie,
        )
        if (!found) return yield* new NotFound({ what: "request", id: requestId })
        if (found.ownerId !== me) return yield* new Forbidden({ message: "Only the Bot's owner can answer this" })
        yield* expireStale([found.botId])
        const t = yield* now
        const state: RequestState = answer === "decline" ? "declined" : answer === "always" ? "always" : "allowed"
        const [row] = yield* sql<RequestRow>`
          UPDATE bot_requests SET state = ${state}, decided_at = ${t} WHERE id = ${requestId} AND state = 'open'
          RETURNING id, bot_id, person_id, conversation_id, trigger_message_id, state, created_at, decided_at`.pipe(
          Effect.orDie,
        )
        if (!row) return yield* new Conflict({ message: "This request was already answered or has expired" })
        if (answer === "always") {
          yield* sql`
            INSERT INTO bot_grants (bot_id, subject_kind, subject_id, level, "by", created_at)
            VALUES (${row.botId}, 'person', ${row.personId}, 'user', ${me}, ${t})
            ON CONFLICT (bot_id, subject_kind, subject_id) DO NOTHING`.pipe(Effect.orDie)
          // A grant has no effect where use is owner-only: "Always allow" widens it to "only me and people I pick".
          // Where the Group has a setting of its own, that is the one that kept them out.
          const [place] = yield* sql<{ useAccess: string | null; groupId: string }>`
            SELECT p.use_access, p.group_id FROM bot_places p JOIN conversations c ON c.group_id = p.group_id
            WHERE p.bot_id = ${row.botId} AND c.id = ${row.conversationId}`.pipe(Effect.orDie)
          yield* (
            place?.useAccess
              ? sql`UPDATE bot_places SET use_access = 'granted'
                    WHERE bot_id = ${row.botId} AND group_id = ${place.groupId} AND use_access = 'owner'`
              : sql`UPDATE bots SET use_access = 'granted' WHERE id = ${row.botId} AND use_access = 'owner'`
          ).pipe(Effect.orDie)
        }
        yield* settleViews(requestId, answer === "decline" ? "Declined" : "Allowed")
        const [asker] = yield* sql<{
          displayName: string
        }>`SELECT display_name FROM accounts WHERE id = ${row.personId}`.pipe(Effect.orDie)
        return toRequest({ ...row, personName: asker?.displayName ?? null })
      })

      return BotRequests.of({ open, list, answer })
    }),
  )
}
