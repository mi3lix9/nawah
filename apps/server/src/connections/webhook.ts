import type { ConnectionId } from "@nawah/contracts"
import { Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { SqlClient } from "effect/sql"
import { fail, hookConnection, jsonBody, refused, sinceParam } from "./http.ts"
import { OutsideInbox } from "./OutsideInbox.ts"

/** What a webhook Connection takes: one message from one outside person. */
export const WebhookMessage = Schema.Struct({
  /** Who it is at your service (an id, an address); the same `from` is the same contact. */
  from: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(320)),
  name: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
  /** Names a forum Post. */
  subject: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))),
  text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64_000)),
  /** Your conversation id; left out, one Thread per `from`. */
  thread: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))),
  /** Your message id: a resend with the same id is not stored twice. */
  id: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))),
})

/** `POST /api/hooks/connections/:id/:key`: 202 with where it landed. */
const receive = Effect.gen(function* () {
  const c = yield* hookConnection("webhook")
  if (!c) return HttpServerResponse.empty({ status: 404 })
  const body = yield* jsonBody(WebhookMessage)
  if (!body) return fail(400, "Invalid", "Send JSON: { from, text, name?, subject?, thread?, id? }")
  const received = yield* (yield* OutsideInbox)
    .receive(c.id as ConnectionId, {
      externalId: body.from,
      address: body.from,
      name: body.name ?? body.from,
      subject: body.subject ?? null,
      text: body.text,
      threadKey: `thread:${body.thread ?? body.from}`,
      externalMessageId: body.id ?? null,
    })
    .pipe(Effect.result)
  if (received._tag === "Failure") return refused(received.failure, "This Connection is off")
  return HttpServerResponse.jsonUnsafe(
    {
      messageId: received.success.message.id,
      threadId: received.success.rootMessageId,
      contactId: received.success.contactId,
    },
    { status: 202 },
  )
})

/**
 * `GET /api/hooks/connections/:id/:key/replies?since=`: what went out at or after `since`, oldest first, at most 200.
 * A reply at exactly `since` comes again (one in the same millisecond is never lost): keep the ids you have seen.
 */
const replies = Effect.gen(function* () {
  const c = yield* hookConnection("webhook")
  if (!c) return HttpServerResponse.empty({ status: 404 })
  const since = yield* sinceParam
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql<{ id: string; to: string; thread: string; text: string; sentAt: number }>`
    SELECT m.id, oc.external_id AS to, m.body AS text, d.delivered_at AS sent_at,
           (SELECT substr(ot.thread_key, 8) FROM outside_threads ot
            WHERE ot.root_message_id = m.thread_root_id AND ot.thread_key LIKE 'thread:%' ORDER BY ot.created_at LIMIT 1) AS thread
    FROM outside_deliveries d JOIN messages m ON m.id = d.message_id JOIN outside_contacts oc ON oc.id = d.contact_id
    WHERE d.connection_id = ${c.id} AND d.delivered_at >= ${since} AND m.deleted_at IS NULL
    ORDER BY d.delivered_at, m.id LIMIT 200`.pipe(Effect.orDie)
  return HttpServerResponse.jsonUnsafe({ replies: rows })
})

export const WebhookRoutes = Layer.mergeAll(
  HttpRouter.add("POST", "/api/hooks/connections/:id/:key", receive),
  HttpRouter.add("GET", "/api/hooks/connections/:id/:key/replies", replies),
)
