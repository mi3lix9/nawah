import type { ConnectionId } from "@nawah/contracts"
import { Effect } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { InboundEmail, parseFrom, threadKeysOf } from "./email.ts"
import { fail, hookConnection, jsonBody, refused } from "./http.ts"
import { OutsideInbox } from "./OutsideInbox.ts"

/**
 * `POST /api/hooks/connections/:id/:key/email`: an email the provider received, as plain JSON. A reply to an email of
 * the Thread (by In-Reply-To) lands in it; otherwise the sender and subject pick the Thread.
 */
const receive = Effect.gen(function* () {
  const c = yield* hookConnection("email")
  if (!c) return HttpServerResponse.empty({ status: 404 })
  const email = yield* jsonBody(InboundEmail)
  if (!email) return fail(400, "Invalid", "Send JSON: { from, text, fromName?, subject?, messageId?, inReplyTo? }")
  const sender = parseFrom(email.from, email.fromName)
  // Replies go back to this address: it must be one plain email, nothing a header could be built from.
  if (sender === null) return fail(400, "Invalid", "`from` must be one email address")
  const { address, name } = sender
  const keys = threadKeysOf(email, address)
  const received = yield* (yield* OutsideInbox)
    .receive(c.id as ConnectionId, {
      externalId: address,
      address,
      name,
      subject: email.subject ?? null,
      text: email.text,
      threadKey: keys.threadKey,
      replyToKeys: keys.replyToKeys,
      aliasKeys: keys.aliasKeys,
      externalMessageId: email.messageId ? `mid:${email.messageId}` : null,
    })
    .pipe(Effect.result)
  if (received._tag === "Failure") return refused(received.failure, "This Connection is off or the email is empty")
  return HttpServerResponse.jsonUnsafe(
    { messageId: received.success.message.id, threadId: received.success.rootMessageId },
    { status: 202 },
  )
})

export const EmailRoutes = HttpRouter.add("POST", "/api/hooks/connections/:id/:key/email", receive)
